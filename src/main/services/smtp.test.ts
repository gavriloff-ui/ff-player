import { createServer, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { sendMail, SmtpError, type SmtpConfig } from './smtp'

interface Captured {
  auth: string[]
  from: string | null
  recipients: string[]
  data: string
}

function startServer(
  options: { auth?: boolean; rejectRcpt?: string } = {}
): Promise<{
  port: number
  captured: Captured
  close: () => Promise<void>
}> {
  const captured: Captured = { auth: [], from: null, recipients: [], data: '' }

  const server = createServer((socket: Socket) => {
    let inData = false
    let buffer = ''
    socket.write('220 test.local ESMTP\r\n')

    const handle = (line: string): void => {
      if (inData) {
        if (line === '.') {
          inData = false
          socket.write('250 2.0.0 queued\r\n')
        } else {
          captured.data += `${line}\r\n`
        }
        return
      }

      const upper = line.toUpperCase()
      if (upper.startsWith('EHLO')) {
        socket.write(
          options.auth
            ? '250-test.local\r\n250 AUTH PLAIN LOGIN\r\n'
            : '250 test.local\r\n'
        )
      } else if (upper.startsWith('AUTH ')) {
        captured.auth.push(line.slice(5))
        socket.write('235 2.7.0 authenticated\r\n')
      } else if (upper.startsWith('MAIL FROM')) {
        captured.from = line
        socket.write('250 2.1.0 ok\r\n')
      } else if (upper.startsWith('RCPT TO')) {
        if (options.rejectRcpt && line.includes(options.rejectRcpt)) {
          socket.write('550 5.1.1 unknown recipient\r\n')
        } else {
          captured.recipients.push(line)
          socket.write('250 2.1.5 ok\r\n')
        }
      } else if (upper === 'DATA') {
        inData = true
        socket.write('354 end with <CRLF>.<CRLF>\r\n')
      } else if (upper === 'QUIT') {
        socket.write('221 bye\r\n')
        socket.end()
      } else {
        socket.write('502 command not implemented\r\n')
      }
    }

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      let index = buffer.indexOf('\r\n')
      while (index !== -1) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        index = buffer.indexOf('\r\n')
        handle(line)
      }
    })
  })

  const sockets = new Set<Socket>()
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      resolve({
        port,
        captured,
        close: () =>
          new Promise<void>((done) => {
            for (const socket of sockets) socket.destroy()
            server.close(() => done())
          })
      })
    })
  })
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()))
})

function config(port: number, patch: Partial<SmtpConfig> = {}): SmtpConfig {
  return {
    host: '127.0.0.1',
    port,
    security: 'none',
    user: null,
    password: null,
    from: 'report@example.test',
    timeoutMs: 5000,
    ...patch
  }
}

const message = {
  to: ['ops@example.test'],
  subject: 'Отчёт FF Player',
  html: '<b>Показы</b>: 12',
  text: 'Показы: 12'
}

describe('sendMail', () => {
  it('delivers an html message through a plain SMTP session', async () => {
    const server = await startServer()
    cleanups.push(server.close)

    await sendMail(config(server.port), message)

    expect(server.captured.from).toBe('MAIL FROM:<report@example.test>')
    expect(server.captured.recipients).toEqual(['RCPT TO:<ops@example.test>'])
    expect(server.captured.data).toContain('Subject: =?UTF-8?B?')
    expect(server.captured.data).toContain('multipart/alternative')
    expect(server.captured.data).toContain('Content-Type: text/html; charset=utf-8')
    expect(server.captured.data).not.toMatch(/\r\n\.\r\n$/)
  })

  it('authenticates with AUTH PLAIN when the server offers it', async () => {
    const server = await startServer({ auth: true })
    cleanups.push(server.close)

    await sendMail(config(server.port, { user: 'mailer', password: 's3cret' }), message)

    const expected = Buffer.from('\u0000mailer\u0000s3cret').toString('base64')
    expect(server.captured.auth).toEqual([`PLAIN ${expected}`])
  })

  it('reports rejected recipients with the server reply', async () => {
    const server = await startServer({ rejectRcpt: 'nobody@example.test' })
    cleanups.push(server.close)

    await expect(
      sendMail(config(server.port), { ...message, to: ['nobody@example.test'] })
    ).rejects.toBeInstanceOf(SmtpError)
  })

  it('fails clearly when nothing can be reached', async () => {
    await expect(sendMail(config(1), message)).rejects.toThrow(/Не удалось подключиться/)
  })
})
