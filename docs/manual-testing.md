# Ручная проверка и демонстрация

Локальный стенд с демо-данными и сценарии для ручной проверки всех функций и для показа на защите. Оплата — тестовая (`FakePaymentProvider`), письма — в Mailpit.

## Стенд

| Что | Адрес |
| --- | --- |
| Приложение (web) | http://localhost:5173 |
| API + Swagger | http://localhost:3000/api/docs |
| Письма (Mailpit) | http://localhost:8025 |
| БД | `postgresql://lowisko:lowisko@localhost:5432/lowisko_demo` (отдельная от рабочей `lowisko`) |

### Демо-аккаунты

Пароль у всех один: `pnpm demo:reset` печатает его в конце, он же лежит в `.demo/secrets.env` (`SEED_DEMO_PASSWORD`, файл вне git). Задать свой: `SEED_DEMO_PASSWORD=<от 8 символов> pnpm demo:reset`.

| Кто | E-mail | Что у него есть |
| --- | --- | --- |
| Суперадмин | `superadmin@lowisko.test` | Организации, заявки на водоёмы, предложения водоёмов |
| Админ «Sielawa» | `admin.sielawa@lowisko.test` | Koło PZW „Sielawa” (demo): Jezioro Srebrne, Starorzecze Narwi |
| Админ «Lipowy Staw» | `admin.lipowy@lowisko.test` | Gospodarstwo Rybackie „Lipowy Staw” (demo): Staw Lipowy |
| Инспектор | `straznik@lowisko.test` | Strażnik организации «Sielawa» |
| Рыбак Jan | `jan.kowalski@lowisko.test` | Годовое разрешение «Roczne» (Sielawa, действует), истёкшее «Dzienne» (Lipowy), сезон уловов в реестре |
| Рыбачка Anna | `anna.nowak@lowisko.test` | Ничего — покупает первое разрешение |
| Рыбак Kacper | `kacper.wisniewski@lowisko.test` | 14 лет — имеет право на «Roczne — młodzież» |

Витрина (`SEED_SHOWCASE`, T-34) — организации на настоящих озёрах из OpenStreetMap и рыбаки с сезоном уловов:

| Кто | E-mail | Что у него есть |
| --- | --- | --- |
| Админ «Wielkie Jeziora» | `admin.jeziora@lowisko.test` | Okręg PZW „Wielkie Jeziora” (demo): Śniardwy, Mamry, Niegocin, Jezioro Mikołajskie, Bełdany |
| Инспектор «Wielkie Jeziora» | `straznik.jeziora@lowisko.test` | Протоколы проверок за сезон |
| Админ «Górskie Zalewy» | `admin.zalewy@lowisko.test` | Gospodarstwo Rybackie „Górskie Zalewy” (demo): Zalew Soliński, Jezioro Myczkowskie, Jezioro Rożnowskie, Jezioro Czorsztyńskie |
| Админ «Pomorska Sieja» | `admin.sieja@lowisko.test` | Koło PZW „Pomorska Sieja” (demo): Wdzydze, Gołuń, Jezioro Karsińskie |
| Инспектор «Pomorska Sieja» | `straznik.sieja@lowisko.test` | Протоколы проверок за сезон |
| Админ «Złoty Lin» | `admin.lin@lowisko.test` | Организация ждёт активации суперадмином |
| Рыбаки | `tomasz.mazur`, `katarzyna.dabrowska`, `michal.zajac`, `agnieszka.krol`, `stanislaw.wieczorek`, `joanna.lis`, `krzysztof.baran`, `wojciech.grabowski` (`@lowisko.test`) | Годовое разрешение, поездки по однодневным и недельным, уловы с апреля по ноябрь, часть отклонена по правилам |

### Демо-данные

- Каталог: **288 водоёмов из OpenStreetMap**, по 18 в каждом воеводстве (`data/waters/poland-osm.csv`, © участники OpenStreetMap, ODbL), и 5 демо-водоёмов.
- Витрина: ~100 проданных разрешений с апреля по ноябрь, ~470 уловов (около 3 % отклонены по правилам), ~20 протоколов проверки, 2 предложения водоёмов и 1 заявка организации в очереди суперадмина.
- Водоёмы демо: **Jezioro Srebrne**, **Starorzecze Narwi** (Sielawa, продаёт), **Staw Lipowy** (Lipowy Staw, продаёт), **Jezioro Wąsosze** (не подключён — только реестр, внешний владелец), **Staw Głęboczek** (не подключён — для заявки организации).
- Типы разрешений Sielawa: Dzienne 30 zł, Tygodniowe 90 zł, Roczne 300 zł, Roczne — młodzież 150 zł. Lipowy: Dzienne 40 zł, Dzienne — senior 20 zł.
- Правила сверх общих: карп в Sielawa ≥ 35 см и 2 шт. в день (на все водоёмы); щука на Jezioro Srebrne ≥ 50 см (общее — 45); карп на Staw Lipowy ≥ 40 см и не больше 5 кг в день.
- Общие правила, удобные в ноябре: **pstrąg potokowy** (запретный период 1.09–31.01), **troć wędrowna / łosoś** (1.10–28.02), **jesiotr ostronosy** — охраняемый, только отпустить.

### Запуск одним нажатием (macOS)

В корне репозитория два файла для Finder:

- **`demo-start.command`** — двойной щелчок запускает всё: Node.js 24 (через nvm или Homebrew, если его нет), pnpm, Docker Desktop, зависимости, демо-базу (при первом запуске заполняется), API и web, затем открывает браузер. В окне Terminal — адреса и пароль демо-аккаунтов. Остановить: Ctrl+C или закрыть окно (база остаётся в Docker).
- **`demo-reset.command`** — то же, но сначала пересоздаёт демо-данные с датами от сегодняшнего дня. Нужен перед показом, если с прошлого заполнения прошло несколько дней.

Логи API и web — `.demo/logs/`. Если порт 3000 или 5173 занят (уже запущен `pnpm dev`), скрипт останавливается с подсказкой.

### Перенос на другой Mac

Один раз на новом ноутбуке:

1. Установить **Docker Desktop** (https://www.docker.com/products/docker-desktop/), открыть его и дождаться «Engine running».
2. Установить **Homebrew** (https://brew.sh) — через него скрипт сам поставит Node.js 24. Если уже есть nvm, Homebrew не нужен.
3. Склонировать репозиторий (он публичный, вход в GitHub не нужен) — в Terminal:

```bash
git clone https://github.com/Ar1Mi/poland-fishing-platform.git ~/lowisko
```

4. Открыть папку `~/lowisko` в Finder и дважды щёлкнуть **`demo-start.command`**. Если macOS спросит, можно ли открыть файл из интернета, — правый щелчок → «Открыть» → «Открыть». Первый запуск ставит зависимости (несколько минут), следующие стартуют примерно за 20 секунд.

Пароль демо-аккаунтов на новом ноутбуке будет свой: его генерирует первый запуск и показывает в окне Terminal (и в `.demo/secrets.env`).

Без интернета на месте показа: запустите `demo-start.command` дома один раз — зависимости и образы Docker останутся на ноутбуке. Подложке карты (тайлы OpenStreetMap) нужен интернет.

### Запуск и сброс вручную

Из корня репозитория, под Node 24. Пересоздать демо-базу и заполнить её (≈ 20 с; запускает и `db`, `mailpit`):

```bash
pnpm demo:reset
```

Запустить API на демо-базе и web — в двух терминалах:

```bash
pnpm demo:api
```

```bash
pnpm --filter web dev
```

`scripts/demo.sh` при первом запуске создаёт `.demo/secrets.env` (ключи подписи QR и секрет JWT, в git не попадает): QR-коды и сессии переживают перезапуск API. Удалите файл, чтобы сменить ключи. После `pnpm demo:reset` перезапустите API — база пересоздана.

### Что учесть

- Даты уловов в seed отсчитываются от дня запуска seed, поэтому через несколько дней «сегодняшних» уловов уже нет — сбросьте базу перед демонстрацией.
- Разные роли удобно держать в разных окнах: обычное окно, окно инкогнито, другой браузер (сессия — cookie на браузер).
- Телефонный вид: DevTools → Toggle device toolbar → ширина 375 px.
- **QR без телефона.** Телефон не откроет `localhost`, поэтому ссылку проверки берите так: на странице разрешения откройте DevTools → Network, найдите запрос `me/permits/<id>`, в ответе скопируйте `qrToken` и откройте `http://localhost:5173/verify/<qrToken>`.
- **Офлайн в режиме разработки.** Service Worker работает только в продакшн-сборке. В `pnpm dev` проверяйте офлайн без перезагрузки страницы: открыть форму улова онлайн → DevTools → Network → Offline. Полный офлайн (перезагрузка без сети, установка PWA) проверяет E2E-тест `scenario-b.spec.ts` на сборке.

---

## Сценарии

Каждый сценарий: шаги → что должно получиться. Галочки ставьте прямо здесь.

### 1. Гость: каталог, карта, языки

1. Откройте http://localhost:5173 без входа.
   - [ ] Карта с 5 водоёмами, список под картой, «od 30,00 zł» у подключённых.
2. Поиск «Srebrne» → «Szukaj».
   - [ ] В списке один водоём, карта приблизилась к нему.
3. «Filtry» → Rodzaj «Staw»; затем Zezwolenia «Tylko rejestr».
   - [ ] Фильтры работают вместе, счётчик «Filtry (2)».
4. Откройте **Jezioro Srebrne**.
   - [ ] Карточка: тип, воеводство, организация, описание, типы разрешений с ценами, «Zasady połowu» (щука от 50 см — строже общего правила).
5. Откройте **Jezioro Wąsosze**.
   - [ ] «Tylko rejestr», внешний владелец, предложение добавить внешнее разрешение.
6. Переключатель языка в шапке → English, затем Русский.
   - [ ] Весь интерфейс переведён, воеводство — «Masovian» / «Мазовецкое», цена в формате языка; после перезагрузки язык сохраняется.
7. Неизвестный адрес, например `/abc`.
   - [ ] Страница «Nie znaleziono strony».

### 2. Регистрация, подтверждение e-mail, сброс пароля

1. «Załóż konto» → заполните форму новым адресом, например `test1@lowisko.test`, отметьте политику.
   - [ ] «Sprawdź skrzynkę»; в Mailpit письмо со ссылкой.
2. Попробуйте войти до подтверждения.
   - [ ] Ошибка «Potwierdź adres e-mail».
3. Откройте ссылку из письма → войдите.
   - [ ] Вход работает, в шапке «Cześć, …».
4. Выйдите → «Nie pamiętasz hasła?» → письмо в Mailpit → новый пароль.
   - [ ] Старый пароль не подходит, новый подходит; повторное открытие ссылки — «link jest nieprawidłowy».

### 3. Покупка разрешения (сценарий А)

Аккаунт: **Anna**.

1. Гостем откройте Jezioro Srebrne → «Kup: Dzienne».
   - [ ] Просит войти; после входа возвращает к покупке.
2. Дата начала — сегодня → «Przejdź do płatności».
   - [ ] Страница тестовой оплаты с суммой 30,00 zł.
3. «Zapłać».
   - [ ] «Zezwolenie opłacone», затем «Pokaż zezwolenie i kod QR»; в Mailpit письмо о покупке.
4. «Moje zezwolenia» → разрешение.
   - [ ] Статус «Aktywne», QR, срок «od … do … włącznie», «Pobierz PDF» скачивает PDF с QR.
5. Купите ещё одно и на странице оплаты нажмите «Odrzuć płatność».
   - [ ] «Płatność nie została zrealizowana», разрешение «Anulowane».
6. Попробуйте купить «Roczne — młodzież».
   - [ ] Отказ: «Ta zniżka Ci nie przysługuje» (Anna старше 16).
7. Под **Kacper** купите «Roczne — młodzież».
   - [ ] Покупка проходит.
8. Дата начала в прошлом или дальше допустимого.
   - [ ] Ошибка у поля даты.

### 4. Запись улова и проверка правил (сценарий Б, онлайн)

Аккаунт: **Anna** (после сценария 3) или **Jan**.

1. «Dodaj połów» → Jezioro Srebrne, **Karp**, 42 см, «Zabrana» → «Zapisz połów».
   - [ ] «Połów zapisany w rejestrze».
2. Karp 30 см, «Zabrana».
   - [ ] Форма не отправляет: нарушение «Poniżej wymiaru ochronnego» (35 см из правила организации) видно сразу, на устройстве. С «Wypuszczona» — сохраняется.
3. Ещё два карпа ≥ 35 см, «Zabrana», в тот же день.
   - [ ] Второй принят, третий — «Dzienny limit sztuk» (лимит 2 считается по всем водоёмам).
4. Szczupak 48 см, «Zabrana» на Jezioro Srebrne.
   - [ ] Отказ: от 50 см (правило водоёма строже общего 45 см).
5. Pstrąg potokowy любой длины, «Zabrana».
   - [ ] «Okres ochronny» (1.09–31.01).
6. Jesiotr ostronosy.
   - [ ] «Gatunek chroniony» — только отпустить.
7. Время улова в будущем.
   - [ ] «Czas w przyszłości».
8. «Rejestr połowów».
   - [ ] Уловы по дням, у отклонённых — причина и код `BR-xx`; «Popraw» / «Usuń» доступны до конца окна правки; можно добавить фото улова.
9. «Moje statystyki».
   - [ ] Число уловов, забранные / отпущенные, по видам и водоёмам за сезон.
10. Под **Jan** откройте форму улова и реестр.
    - [ ] В списке водоёмов — только водоёмы действующего «Roczne» (Staw Lipowy — по истёкшему «Dzienne», его там нет); старые уловы с Lipowy остаются в реестре, сезоны переключаются.

### 5. Офлайн-запись и синхронизация (сценарий Б, офлайн)

Аккаунт: **Jan**.

1. Онлайн откройте «Dodaj połów», затем DevTools → Network → Offline.
   - [ ] Бейдж «Offline» / баннер «Brak sieci».
2. Запишите карпа 40 см, «Zabrana».
   - [ ] «Zapisano na urządzeniu», в реестре — «Do synchronizacji».
3. Запишите карпа 30 см «Zabrana».
   - [ ] Нарушение показано без сети (проверка на устройстве теми же правилами).
4. Верните сеть (No throttling).
   - [ ] Улов уходит сам (или «Synchronizuj»), статус «Przyjęty» / «Odrzucony» с причиной.
5. Запишите офлайн и нажмите «Wyloguj się».
   - [ ] Предупреждение о неотправленных уловах.

### 6. Проверка инспектором (сценарий В)

Аккаунты: **Jan** (рыбак), **straznik** (инспектор), **admin.lipowy** (чужая организация).

1. Под Jan откройте «Roczne» → «Pokaż kod na pełnym ekranie».
   - [ ] Крупный QR, подсказка про яркость.
2. Возьмите ссылку проверки (см. «QR без телефона») и откройте её в окне инкогнито без входа.
   - [ ] «Zezwolenie ważne», организация, срок; данных владельца нет, есть «Zaloguj się jako strażnik».
3. Измените в ссылке один символ токена.
   - [ ] «Zezwolenie nieważne» — подпись не сходится.
4. В инкогнито войдите как **straznik** через эту кнопку.
   - [ ] Имя, год рождения, номер разрешения, сегодняшние уловы Jan.
5. Протокол: «Naruszenie», заметка, «Dodaj moją lokalizację» (по желанию) → «Zapisz protokół».
   - [ ] «Protokół zapisany o …».
6. Та же ссылка под **admin.lipowy**.
   - [ ] Только публичная часть — чужая организация.
7. Под **admin.sielawa** → «Moje organizacje» → «Protokoły kontroli».
   - [ ] Протокол виден с результатом и инспектором.

### 7. Внешнее разрешение и PDF-реестр (сценарий Г)

Аккаунт: **Kacper** или **Anna**.

1. Откройте Jezioro Wąsosze → «Dodaj zezwolenie zewnętrzne na to łowisko».
   - [ ] Форма открыта с этим водоёмом.
2. Заполните: выдавший, номер, срок, фото/PDF → сохранить.
   - [ ] Карточка внешнего разрешения, фото можно скачать.
3. Запишите на него улов (например, okoń, zabrany) и недомерок szczupaka 40 см.
   - [ ] Проверка по общим правилам: щука < 45 см не сохраняется как забранная.
4. На карточке «Pobierz rejestr 2026 (PDF)».
   - [ ] PDF с забранными рыбами, нарушения отмечены.
5. «Usuń zezwolenie».
   - [ ] Отказ: на нём есть уловы.

### 8. Подключение новой организации (сценарий Д)

Аккаунты: новый пользователь (из сценария 2), **superadmin**, **jan**.

1. Новый пользователь → «Moje organizacje» → «Zgłoś organizację do serwisu»: название, NIP (например, `9990000020`; неверная контрольная сумма даёт ошибку), тип, e-mail.
   - [ ] «Czeka na aktywację».
2. **superadmin** → «Administracja» → «Organizacje» → «Aktywuj».
   - [ ] Статус «Aktywna».
3. Новый админ → «Wnioski o łowiska» → найти **Staw Głęboczek** → приложить PDF или JPG → «Wyślij wniosek».
   - [ ] Заявка «Oczekuje na decyzję».
4. **superadmin** → «Wnioski o łowiska» → скачать документ → «Zatwierdź».
   - [ ] Водоём подключён к организации.
5. Новый админ → «Łowiska» → Staw Głęboczek: описание, сезон, фото.
   - [ ] Видны на публичной карточке.
6. «Rodzaje zezwoleń» → новый тип (название, срок, цена `25,50`, водоём).
   - [ ] На карточке водоёма появилась кнопка «Kup».
7. «Zasady połowu» → правило, например лещ ≥ 30 см на этом водоёме.
   - [ ] Видно в «Zasady połowu» на карточке водоёма.
8. «Członkowie i zaproszenia» → пригласить, например, `anna.nowak@lowisko.test` как Strażnik.
   - [ ] Письмо в Mailpit; Anna по ссылке входит и принимает; в шапке у неё появилась организация.
9. **jan** покупает новый тип → админ в «Sprzedane zezwolenia» → «Unieważnij» с причиной.
   - [ ] У Jan разрешение «Unieważnione» без QR, видна дата и причина.

### 9. Панель организации

Аккаунт: **admin.sielawa**.

1. «Statystyki i eksport połowów» → период.
   - [ ] Продажи по месяцам и типам, уловы по видам и водоёмам.
2. «Pobierz plik CSV».
   - [ ] CSV открывается в таблице, есть отклонённые с причиной, без данных рыбака.
3. «Sprzedane zezwolenia» → фильтр по статусу, поиск по номеру, пагинация.
4. «Członkowie i zaproszenia» → сменить роли, удалить участника; попытка снять роль у единственного админа.
   - [ ] Последний админ не снимается.
5. «Rodzaje zezwoleń» → тип с продажами.
   - [ ] Срок, скидка и водоёмы заблокированы, можно «Wstrzymaj sprzedaż» — на карточке водоёма тип пропадает.

### 10. Суперадмин: предложения водоёмов и блокировка

1. Под любым рыбаком: на карте «Nie ma Twojego łowiska na mapie? Zaproponuj je» → название, тип, воеводство, точка на карте.
   - [ ] «Propozycja wysłana»; на карте её пока нет.
2. **superadmin** → «Propozycje łowisk» → поправить и «Opublikuj» (или «Odrzuć»).
   - [ ] Водоём появился на карте.
3. **superadmin** → «Organizacje» → «Zablokuj» Lipowy Staw.
   - [ ] Staw Lipowy: «Sprzedaż online wstrzymana»; админ Lipowy видит «Organizacja jest zablokowana». Затем «Aktywuj ponownie».

### 11. Профиль и RODO

Аккаунт: созданный в сценарии 2 (не демо — его удалим).

1. «Mój profil» → изменить имя → сохранить.
2. «Pobierz moje dane».
   - [ ] JSON с профилем, разрешениями, уловами.
3. «Usuń konto» → неверный пароль, затем верный.
   - [ ] Неверный — ошибка; верный — «Konto usunięte», войти больше нельзя.
4. Под **admin.sielawa**: если удалённый был участником или покупателем.
   - [ ] Вместо имени — «Konto usunięte».

### 12. Безопасность (быстрые проверки)

1. Под **admin.lipowy** откройте `http://localhost:5173/org/de000001-0000-4000-8000-000000000001/permits` (организация Sielawa).
   - [ ] Нет доступа (403), чужие данные не показаны.
2. Под рыбаком откройте `/admin/orgs`.
   - [ ] Нет доступа.
3. Несколько раз подряд неверный пароль.
   - [ ] «Zbyt wiele prób. Spróbuj ponownie za chwilę.»
4. Выйдите и нажмите «Назад» в браузере на закрытой странице.
   - [ ] Перенаправление на вход.

---

## Показ преподавателю (5–7 минут)

Перед показом: `pnpm demo:reset`, затем `pnpm demo:api` и `pnpm --filter web dev`. Два окна: обычное и инкогнито.

1. **Карта (1 мин).** Главная: 293 водоёма по всей Польше, кластеры. Фильтр «Województwo» → warmińsko-mazurskie, поиск «Śniardwy» → карточка: организация, цены, правила ловли (sandacz от 50 см — правило организации строже общего), сезон.
2. **Покупка (1,5 мин).** Anna (`anna.nowak@lowisko.test`): на Śniardwy «Kup: Dzienne» → тестовая оплата «Zapłać» → разрешение с QR.
3. **Реестр (1,5 мин).** «Dodaj połów»: sandacz 55 см «Zabrana» — принят; sandacz 40 см — нарушение сразу, до отправки. Затем `tomasz.mazur@lowisko.test` → «Rejestr połowów» и «Moje statystyki» — полный сезон.
4. **Проверка (1 мин).** Ссылка проверки разрешения Anna (см. «QR без телефона») в инкогнито → вход `straznik.jeziora@lowisko.test` → данные и сегодняшние уловы → протокол.
5. **Организация (1 мин).** `admin.jeziora@lowisko.test` → «Statystyki»: продажи по месяцам и типам, уловы по видам и водоёмам; «Pobierz plik CSV».
6. **Суперадмин и языки (30 с).** `superadmin@lowisko.test` → «Organizacje» (ждёт «Złoty Lin»), «Propozycje łowisk»; переключить язык на English / Русский.

## Демонстрация на защите (≈ 10 минут)

Перед показом сбросьте демо-базу (раздел «Запуск и сброс») и откройте три окна: обычное (рыбак), инкогнито (инспектор), второй браузер (админ). Телефонный вид в DevTools — 375 px.

1. **Каталог (1 мин).** Карта, поиск «Srebrne», карточка с правилами — «zasady łowiska są surowsze niż przepisy ogólne».
2. **Покупка (2 мин).** Anna: «Kup: Dzienne» → вход → тестовая оплата → разрешение с QR, письмо в Mailpit.
3. **Реестр (2 мин).** Карп 42 см принят; карп 30 см — нарушение сразу на телефоне; третий карп — суточный лимит; реестр с причинами.
4. **Офлайн (1 мин).** Network → Offline, улов «Zapisano na urządzeniu», сеть вернулась — «Przyjęty».
5. **Инспектор (2 мин).** QR на весь экран → ссылка в инкогнито: публично «ważne» → вход strażnika → данные и сегодняшние уловы → протокол; подделанный токен — «nieważne».
6. **Организация (1 мин).** admin.sielawa: статистика, CSV, протоколы, аннулирование разрешения.
7. **Языки (30 с).** Переключить на English / Русский.

Запасной ход: если что-то не работает вживую, те же сценарии проходят E2E-тесты (`pnpm e2e`, файлы `apps/web/e2e/scenario-*.spec.ts`) — можно показать прогон.
