# OpenChamber Agents — StreamDock / MiraBox plugin

Плагин для StreamDock, который показывает на кнопках, какие сессии **OpenCode /
OpenChamber** сейчас работают, что делает агент, сколько он трудится и какие сессии
ждут ответа.

## Действия

| Действие | UUID | На экране | Нажатие | Крутилка |
|---|---|---|---|---|
| Агент (сессия) | `com.openchamber.agents.session` | Проект, модель, статус (`WORK`/`IDLE`/`ASK`/`PAUSE`/`OFF`), действие и время работы; GIF-анимация при работе | Переключить OpenChamber на сессию | Выбрать сессию |
| Агенты (все) | `com.openchamber.agents.all` | До 4 сессий списком / плиткой / счётчиком `N/M busy` | Обновить | Сменить вид |
| Требуют внимания | `com.openchamber.agents.attention` | Число сессий, ждущих ответа (красная рамка) | Перейти к первой | — |

- Дизайны: `neon`, `terminal`, `radar`, `minimal`, `split`, `cyberpunk`.
- Виды для «все»: список (`rows`), плитка (`grid`), счётчик (`big`).
- Состояния: **WORK** (синий), **IDLE** (зелёный), **ASK** (янтарный), **PAUSE** (серый,
  `busy` без реальной активности), **ERROR** (красный), **OFFLINE** (тёмно-серый).
- Property Inspector: выбор сессии (или «Авто — самая активная»), дизайн, вид.

## Требования

- **Windows 10/11 x64**, .NET 10 Runtime.
- Запущенный **OpenChamber** (десктоп) с активным OpenCode-сервером.
- Порт API OpenChamber определяется автоматически (`tasklist` + `netstat` + `/health`);
  можно задать вручную переменной окружения `OPENCHAMBER_API`.

## Установка

Склонируйте репозиторий в каталог плагинов Stream Dock под именем
`com.openchamber.agents.sdPlugin` и перезапустите Stream Dock.

```powershell
git clone https://github.com/gravity-ds/mirabox-openchamber-agents.git "$env:APPDATA\HotSpot\StreamDock\plugins\com.openchamber.agents.sdPlugin"
```

После перезапуска появится категория **OpenChamber**.

## Как это работает

- `plugin/index.js` — WebSocket Stream Dock, автопоиск API OpenChamber, опрос
  `GET /api/sessions/snapshot`, `GET /api/session/active`, SSE `/api/event`, переключение
  сессии через `POST /api/sessions/:id/view`.
- «Работает / пауза» определяется по совокупности `busy`, наличия в `active` и свежести
  `lastUpdateAt` (см. таблицу в коде); зависший `busy` помечается как `PAUSE`.
- `plugin/bin/oc-render.exe` — нативный рендерер (C# + GDI+ + ImageSharp): принимает JSON
  по stdin и отдаёт base64 GIF 144×144 (8 кадров для работающего агента, 1 кадр для
  остальных состояний).
- Токен не нужен: используется локальный API OpenChamber на loopback.

## Сборка рендерера

```powershell
dotnet build src\oc-render.csproj -c Release -o plugin\bin
```

Диагностика:

```powershell
plugin\bin\oc-render.exe --once   # создаст demo-*.gif для разных состояний
```

## Структура

```
manifest.json / package.json / ru.json / en.json
images/                      # иконки действий 72/144, plugin 128, category 48
plugin/
  index.js                   # WebSocket + API/SSE + логика кнопок
  bin/                       # oc-render.exe + зависимости .NET 10 (ImageSharp, System.Drawing.Common)
propertyInspector/           # выбор сессии, дизайна, вида
src/                         # исходники рендерера (C#): Program.cs, oc-render.csproj
```

В `plugin/bin` также лежат сторонние библиотеки SixLabors.ImageSharp и
System.Drawing.Common — к ним применяются их собственные лицензии.
