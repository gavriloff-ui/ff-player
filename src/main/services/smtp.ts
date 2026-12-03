/**
 * Minimal SMTP client (RFC 5321) used to send the statistics report.
 *
 * Supports implicit TLS (465), STARTTLS and plain connections with AUTH
 * PLAIN / LOGIN. It lives in the main process and is covered by a test
 * against a tiny in-process SMTP server, because the package is offline
 * besides the LAN and no mail library is bundled.
 */
import { createHash, randomBytes } from 'node:crypto'
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'

export type SmtpSecurity = 'tls' | 'starttls' | 'none'

export interface SmtpConfig {
  host: string
  port: number
  security: SmtpSecurity
  user: string | null
  password: string | null
  from: string
  timeoutMs?: number
}

export interface MailMessage {
  to: string[]
  subject: string
  html: string
  text: string
}

export class SmtpError extends Error {
  constructor(
    message: string,
    readonly code?: number
  ) {
    super(message)
    this.name = 'SmtpError'
  }
}

interface Reply {
  code: number
  lines: string[]
}

/** Reads `\r\n`-terminated protocol lines, keeping a partial line buffered. */

/**
 * Reads `\r\n`-terminated protocol lines and assembles SMTP replies (multi
 * line replies use `250-...` continuation lines). The parser is the only
 * owner of the connection state: it resolves the pending reader or queues the
 * reply, so no callback can observe a half-consumed state.
 */
export class SmtpConnection {
  private buffer = ''
  private pending: Reply | null = null
  private replies: Reply[] = []
  private waiters: Array<{ resolve: (reply: Reply) => void; reject: (error: Error) => void }> = []
  private failure: Error | null = null
  private socket: Socket | TLSSocket

  constructor(socket: Socket | TLSSocket) {
    this.socket = socket
    this.attach()
  }

  /** Replaces the transport after a STARTTLS upgrade, keeping buffered state. */
  useSocket(socket: Socket | TLSSocket): void {
    this.socket = socket
    this.attach()
  }

  get raw(): Socket | TLSSocket {
    return this.socket
  }

  private attach(): void {
    this.socket.setEncoding('utf8')
    this.socket.on('data', (chunk: string | Buffer) => this.push(String(chunk)))
    this.socket.on('error', (error) => this.fail(error))
    this.socket.on('close', () =>
      this.fail(new SmtpError('Соединение с почтовым сервером закрыто'))
    )
  }

  private push(chunk: string): void {
    this.buffer += chunk
    let index = this.buffer.indexOf('\r\n')
    while (index !== -1) {
      const line = this.buffer.slice(0, index)
      this.buffer = this.buffer.slice(index + 2)
      this.consumeLine(line)
      index = this.buffer.indexOf('\r\n')
    }
  }

  private consumeLine(line: string): void {
    const match = /^(\d{3})([ -])(.*)$/.exec(line)
    if (!match) {
      this.fail(new SmtpError(`Некорректный ответ сервера: ${line.slice(0, 80)}`))
      return
    }

    const code = Number(match[1])
    if (this.pending && this.pending.code === code) {
      this.pending.lines.push(match[3] ?? '')
    } else {
      this.pending = { code, lines: [match[3] ?? ''] }
    }

    if (match[2] === '-') {
      return
    }

    const reply = this.pending
    this.pending = null
    const waiter = this.waiters.shift()
    if (waiter) {
      waiter.resolve(reply)
    } else {
      this.replies.push(reply)
    }
  }

  private fail(error: Error): void {
    if (this.failure) return
    this.failure = error
    for (const waiter of this.waiters.splice(0)) {
      waiter.reject(error)
    }
  }

  read(): Promise<Reply> {
    if (this.failure) return Promise.reject(this.failure)
    const reply = this.replies.shift()
    if (reply) return Promise.resolve(reply)
    return new Promise<Reply>((resolve, reject) => {
      this.waiters.push({ resolve, reject })
    })
  }

  write(data: string): void {
    if (this.failure) throw this.failure
    this.socket.write(data)
  }

  async command(line: string, expected: number[]): Promise<Reply> {
    this.write(`${line}\r\n`)
    const reply = await this.read()
    if (!expected.includes(reply.code)) {
      throw new SmtpError(reply.lines.join(' ') || `Код ${reply.code}`, reply.code)
    }
    return reply
  }
}

function base64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64')
}

function dotStuff(body: string): string {
  return body
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n')
}

function encodeHeader(value: string): string {
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${base64(value)}?=`
}

function normalizeAddress(value: string): string {
  return value.replace(/[\r\n<>]/g, '').trim()
}

function buildMessage(config: SmtpConfig, message: MailMessage): string {
  const boundary = `ffplayer-${randomBytes(8).toString('hex')}`
  const domain = config.from.split('@')[1] ?? 'ffplayer.local'
  const messageId = `<${Date.now()}.${randomBytes(6).toString('hex')}@${domain}>`
  const headers = [
    `From: ${encodeHeader('FF Player')} <${normalizeAddress(config.from)}>`,
    `To: ${message.to.map(normalizeAddress).join(', ')}`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ]

  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(message.html),
    `--${boundary}--`,
    ''
  ].join('\r\n')

  return dotStuff(`${headers.join('\r\n')}\r\n\r\n${body}`)
}

function connectSocket(config: SmtpConfig): Promise<Socket | TLSSocket> {
  const timeout = config.timeoutMs ?? 20_000
  return new Promise((resolve, reject) => {
    const socket =
      config.security === 'tls'
        ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
        : netConnect({ host: config.host, port: config.port })

    let settled = false
    const fail = (error: Error): void => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(
        new SmtpError(`Не удалось подключиться к ${config.host}:${config.port}: ${error.message}`)
      )
    }

    socket.on('error', fail)
    socket.setTimeout(timeout, () => fail(new SmtpError('Почтовый сервер не ответил вовремя')))
    socket.once(config.security === 'tls' ? 'secureConnect' : 'connect', () => {
      if (settled) return
      settled = true
      resolve(socket)
    })
  })
}

function upgradeToTls(socket: Socket, host: string): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({ socket, servername: host }, () => resolve(secure))
    secure.once('error', reject)
  })
}

/** Sends one message and rejects with a readable {@link SmtpError}. */
export async function sendMail(config: SmtpConfig, message: MailMessage): Promise<void> {
  if (message.to.length === 0) {
    throw new SmtpError('Не указаны получатели отчёта')
  }

  const socket = await connectSocket(config)
  const connection = new SmtpConnection(socket)

  try {
    const greeting = await connection.read()
    if (greeting.code !== 220) {
      throw new SmtpError(greeting.lines.join(' '), greeting.code)
    }

    const hostname = 'ffplayer.local'
    let ehlo = await connection.command(`EHLO ${hostname}`, [250])

    if (config.security === 'starttls') {
      await connection.command('STARTTLS', [220])
      const secure = await upgradeToTls(connection.raw as Socket, config.host)
      connection.useSocket(secure)
      ehlo = await connection.command(`EHLO ${hostname}`, [250])
    }

    if (config.user && config.password) {
      const authLine = ehlo.lines.find((line) => line.toUpperCase().startsWith('AUTH'))
      const mechanisms = authLine ? authLine.slice(4).toUpperCase().split(/\s+/) : []
      if (mechanisms.includes('PLAIN')) {
        await connection.command(
          `AUTH PLAIN ${base64(`\u0000${config.user}\u0000${config.password}`)}`,
          [235]
        )
      } else {
        await connection.command('AUTH LOGIN', [334])
        await connection.command(base64(config.user), [334])
        await connection.command(base64(config.password), [235])
      }
    }

    await connection.command(`MAIL FROM:<${normalizeAddress(config.from)}>`, [250])
    for (const recipient of message.to) {
      await connection.command(`RCPT TO:<${normalizeAddress(recipient)}>`, [250, 251])
    }
    await connection.command('DATA', [354])
    connection.write(`${buildMessage(config, message)}\r\n.\r\n`)
    const accepted = await connection.read()
    if (accepted.code !== 250) {
      throw new SmtpError(accepted.lines.join(' '), accepted.code)
    }

    try {
      await connection.command('QUIT', [221])
    } catch {
      // The message is already accepted; a missing QUIT reply is harmless.
    }
  } finally {
    connection.raw.destroy()
  }
}

/** Stable short fingerprint so the UI can tell whether a password is stored. */
export function secretFingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12)
}
