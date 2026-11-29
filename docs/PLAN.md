# IPTV Signage Player — план

> Статус: этапы 1–5 реализованы — каркас, HLS-плеер, рекламный движок,
> панель управления, статистика, ночной режим, watchdog, сборка
> Windows-установщика в CI и автообновление. Осталось подписать установщик.

## 1. Концепция

Одно Windows-приложение: киоск-плеер IPTV + движок рекламы по таймеру + LAN веб-панель + статистика. Всё локально (SQLite, файлы роликов), интернет нужен только для потоков.

```
┌─────────────────────────┐         ┌──────────────────────────────┐
│ Chromium: плеер (kiosk) │◄──IPC──►│ Electron main                │
│ HLS + слой рекламы      │         │ ├ SQLite                     │
└─────────────────────────┘         │ ├ Планировщик рекламы/экрана │
                                    │ ├ Fastify API + WebSocket    │
┌─────────────────────────┐  HTTP   │ ├ Хранилище роликов и логов  │
│ Браузер: админ-панель   │◄───────►│ └ ffmpeg (проба/конвертация) │
└─────────────────────────┘         └──────────────────────────────┘
```

## 2. Решения

| Вопрос | Решение |
|---|---|
| Платформа | Windows 10/11 |
| Источник IPTV | HLS / m3u8 |
| Управление | LAN-панель на устройстве |
| Масштаб | Один экран |
| Стек | Electron + React + TypeScript |
| Реклама | Видео + картинки |
| Ночной режим | Нужен |
| Авторизация панели | Логин и пароль |
| Авторизация потоков | Не требуется |

## 3. Технологии

| Слой | Выбор |
|---|---|
| Оболочка | Electron + electron-vite |
| UI | React + TypeScript + Tailwind |
| Плеер | `hls.js` + два `<video>` (эфир и реклама) |
| Сервер в main | Fastify + WebSocket + multipart |
| БД | `better-sqlite3` (WAL, миграции) |
| Валидация | zod |
| Медиа | `ffmpeg-static` / `ffprobe-static` |
| Графики | Recharts |
| Логи | pino + ротация |
| Тесты | Vitest + Playwright (E2E, позже) |
| Сборка | electron-builder → NSIS + portable x64 |

## 4. Данные (SQLite)

```sql
settings(key PK, value)
users(id, login UNIQUE, password_hash, created_at, updated_at)
channels(id, name, url, logo, sort_order, enabled, created_at)

ad_assets(id, name, kind,            -- video | image
          source_file, play_file,
          mime, duration_ms, width, height,
          size_bytes, checksum, thumb, created_at)

campaigns(id, name, asset_id, schedule_id, enabled, priority, weight,
          starts_at, ends_at, days_mask, time_from, time_to,
          max_per_day, min_gap_min)

schedules(id, name, kind, config_json, enabled)
          -- kind: ad_interval | ad_cron | ad_manual | screen_on | screen_off

ad_plays(id, campaign_id, asset_id, channel_id, started_at, ended_at,
         watched_ms, completed, trigger)
channel_sessions(id, channel_id, started_at, ended_at, seconds, errors)
system_events(id, level, code, message, meta_json, created_at)
```

`campaigns` — **что** показывать, `schedules` — **когда**; расписания экрана (`screen_*`) живут в той же таблице.

## 5. Рекламный движок

**Вставка поверх live:** эфир играет в фоновом `<video>` (muted), реклама — во втором. За 3–5 с до показа ролик предзагружается, затем плавно меняются видимость и звук; по окончании — возврат в актуальный эфир без перезапуска потока.

**Правила:** приоритет → weighted random; окно дат, дни недели, часы; лимит в день; минимальный интервал; защита от наложения; ручной запуск из панели — высший приоритет; битый файл пропускается с записью в `system_events`.

**Картинки:** PNG/JPG/WebP + заданная длительность → ffmpeg генерирует MP4 (H.264, yuv420p, 1920×1080 с padding, тихая дорожка). Дальше плеер работает с любым материалом одинаково; прогресс конвертации виден в панели.

**Таймер:** «каждые N минут» (от старта эфира или от начала часа), cron-время, ручной режим. Глобальный тумблер «реклама вкл/выкл».

## 6. Плеер и киоск

- Полноэкранное окно без рамки, отключённые меню и контекстное меню, скрытие курсора.
- `powerSaveBlocker`, автозапуск, single instance lock.
- Реконнект с backoff, health-check `hls.js`, счётчик ошибок, fallback-заставка «нет сигнала».
- Список каналов, запоминание последнего, переключение из панели.

## 7. Ночной режим экрана

- Расписание `screen_off` / `screen_on` (по дням и времени).
- База: чёрный полноэкранный слой + опционально пауза потока (настройка).
- Опция «реально гасить монитор»: P/Invoke `SendMessage(WM_SYSCOMMAND, SC_MONITORPOWER)` через PowerShell-хелпер.
- Ручная кнопка «Погасить экран сейчас» в панели.
- Пробуждение по расписанию, событие пишется в статистику.

## 8. Веб-панель (LAN)

Вход: логин + пароль (первый запуск — мастер создания учётной записи). Хеш scrypt, JWT 12 ч, rate-limit и блокировка после серии неудач, смена пароля инвалидирует сессии.

Экраны: Дашборд → Каналы → Реклама (библиотека + кампании) → Расписание (реклама и экран) → Статистика → Настройки → Логи.

Возможности: play/pause/stop, смена канала, громкость, вкл/выкл рекламы, ручной запуск ролика, загрузка drag&drop, живой статус по WebSocket. Адаптивно под телефон. Порт по умолчанию `7575`.

## 9. API

```
POST /api/auth/login | logout | change-password
GET  /ws
POST /api/player/{play|pause|stop|volume|channel}
GET/POST/PUT/DELETE /api/channels
POST /api/ads/upload   GET/DELETE /api/ads
GET/POST/PUT/DELETE /api/campaigns
GET/POST/PUT/DELETE /api/schedules
POST /api/ads/enabled  POST /api/ads/play-now
POST /api/screen/blank | /api/screen/wake
GET  /api/stats/{summary|by-ad|by-channel}?from&to
GET  /api/stats/export.csv
GET/PUT /api/settings  GET /api/system/logs
```

## 10. Статистика

События пишутся сразу (старт/конец ролика, `watched_ms`, `completed` при ≥95%, сессии каналов, ошибки, ночной режим), ночью — rollup в дневные агрегаты.

Дашборд: период день/неделя/месяц/произвольный; показы и досмотры по роликам; время в эфире по каналам; uptime %; ошибки по часам; экспорт CSV. Сырые события — 90 дней, агрегаты — бессрочно.

## 11. Windows и надёжность

- NSIS + portable, правило Windows Firewall для порта панели.
- Данные в `%APPDATA%\ff-player`.
- Watchdog плеера, реконнект потоков, ротация логов, проверка системного времени.
- Автообновление через публичный репозиторий `ff-player-releases`; проверка
  при старте и каждые 6 часов, установка при выходе или по кнопке.

## 12. Этапы

Все этапы 1–5 реализованы. Установщик Windows (NSIS + portable) собирается
в GitHub Actions; подпись и автообновление — следующие задачи.

| Этап | Результат | Критерий |
|---|---|---|
| 1. Каркас | Electron kiosk, SQLite, настройки, HLS, каналы, реконнект | Играет m3u8, переживает обрыв |
| 2. Реклама | Библиотека (видео+картинки), кампании, таймер, overlay, журнал | Ролик выходит по таймеру и возвращает эфир |
| 3. Панель | Fastify+WS, логин/пароль, управление, загрузка, live-статус | С телефона в LAN всё управляется |
| 4. Статистика | Агрегаты, дашборд, периоды, CSV, retention | Корректные цифры за день/неделю/месяц |
| 5. Экран и сборка | Ночной режим, NSIS/portable, автозапуск, watchdog | Ставится на чистую Windows, работает после ребута |

## 13. Вне MVP

Мультиэкранность и центральный сервер, облачное управление, DRM, транскодинг HEVC/RTSP, EPG, нативное мобильное приложение.

## 14. Риски

- Истёкший токен в URL потока → реконнект + понятная ошибка.
- HEVC-каналы не играют в Chromium → валидация и предупреждение.
- Windows Firewall блокирует панель → правило в установщике.
- Сбитые часы ломают cron → проверка времени.
- Утечки памяти `hls.js` при сутках эфира → обязательный soak-тест.
