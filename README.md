# Автобусы Серпухова

Локальное веб-приложение с расписанием маршрутов № 6, 8, 10 и 15. Пассажир ищет прямую поездку между остановками. Диспетчер ведёт журнал отправлений и прибытий. Администратор управляет доступом и загружает версии расписания.

## Запуск через Docker Compose

Запустите Docker Desktop и выполните из папки проекта:

```powershell
docker compose up --build -d --wait
docker compose ps
```

Откройте [http://127.0.0.1:8080](http://127.0.0.1:8080). Compose дождётся готовности PostgreSQL, запустит веб-приложение и проверит, что оно отвечает на `/api/health`. Порт базы доступен внутри сети Compose. Расписания и журнал хранятся в именованном томе и сохраняются после `docker compose down`. Если порт 8080 занят, задайте `BUS_PORT` в окружении или в файле `.env`.

Процедурная версия запускается разовой командой:

```powershell
docker compose --profile tools run --rm --build algorithms --date 2026-11-25 search --from "Станция Серпухов" --to "Улица Захаркина" --time 08:00
```

## Запуск с установленными Java и PostgreSQL

Скрипт найдёт JDK 21 или новее и PostgreSQL в стандартных папках, установит Maven в каталог проекта при необходимости и запустит отдельный экземпляр PostgreSQL с данными в `.local/postgres-data`.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/start-local.ps1
```

Порты можно указать параметрами `-WebPort 8081 -DatabasePort 55433`. Для мобильной демонстрации откройте инструменты разработчика (**F12**) и включите панель устройств (**Ctrl+Shift+M**).

## Вход для сотрудников

| Кабинет | Логин | Пароль для локальной демонстрации |
|---|---|---|
| Диспетчер | `dispatcher` | `Dispatch-Serp15` |
| Администратор | `admin` | `Admin-Serp15` |

Переменные `BUS_DISPATCH_PASSWORD` и `BUS_ADMIN_PASSWORD` задают пароли при создании аккаунтов в новой базе.

## Расписание и проверка

- Исходный [набор расписаний](data/serpukhov.json) содержит опубликованные времена, порядок остановок и дни движения. Это снимок для учебного приложения, фактические отметки добавляет диспетчер. [№ 6](https://serpuhov.busmo.ru/a-6v/), [№ 8](https://serpuhov.busmo.ru/a-8v/), [№ 10](https://serpuhov.busmo.ru/a-10v/), [№ 15](https://kudikina.ru/serpu/bus/15/A).
- На карте показаны остановки с доступными координатами и схематическая линия их последовательности. Подложка хранится в проекте. [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [GoOnBus](https://goonbus.ru/serpyhov).
- Для импорта скачайте **«Пример JSON»** из кабинета администратора. В каждой строке рейса `days` — недельная битовая маска, от понедельника (1) до воскресенья (64). `minute` — минут с начала даты отправления, например 1449 означает 00:09 следующего дня. Последовательность остановок задаёт массив `calls`, один код может повторяться внутри рейса. Дата начала действия выбирается при загрузке.
- В общей [проверочной выборке](data/comparison.json) есть кольцевой и ночной рейсы, отмена, прерывание и расхождение между пунктуальностью отправления и прибытия. Для Java используются тесты JUnit, для Python — pytest.

```powershell
mvn test
python -m pip install -r requirements-dev.txt
python -m pytest -q python
python python/bus_schedule.py --date 2026-11-25 search --from "Станция Серпухов" --to "Улица Захаркина" --time 08:00
```

## Иллюстрация главной страницы

[Изображение автобуса](src/main/resources/static/assets/serpukhov-bus.jpg) создано встроенным ImageGen и сохранено в проекте в оптимизированном JPEG.

> Use case: photorealistic-natural. Asset type: editorial hero photograph for a local Russian transit web app. Landscape 3:2 frame. A single modern low-floor city bus with an off-white body, rich cobalt-blue lower panels and dark windows, three-quarter front view, occupying the middle and slightly right of the frame. The bus is on a paved street in a quiet historic Moscow Oblast town inspired by Serpukhov, with low warm stone buildings and subtle autumn trees. Late afternoon light, pale blue sky, warm pavement, restrained blues and terracotta, realistic documentary travel photography. Keep the bus readable in a central crop with generous margins. No legible signs, no logos, no watermarks, no interface, no text.
