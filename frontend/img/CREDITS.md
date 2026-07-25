# Изображения товаров: источники и лицензии

Все фотографии взяты из открытых источников через каталог
[Openverse](https://openverse.org) и распространяются по свободным лицензиям,
разрешающим коммерческое использование и переработку.

Файлы уменьшены до ширины 900–1024 px и пережаты — это единственное изменение.

| Файл | Товар | Лицензия | Источник |
|---|---|---|---|
| `EL-1001.jpg` | Наушники беспроводные Sonic X2 | CC0 (Public Domain) | [StockSnap](https://stocksnap.io/photo/UXKE7VWPCY) |
| `EL-1002.jpg` | Умная колонка HomeVoice | CC0 (Public Domain) | [StockSnap](https://stocksnap.io/photo/WKV40ATLIY) |
| `EL-1003.jpg` | Powerbank 20000 мАч | CC0 (Public Domain) | [StockSnap](https://stocksnap.io/photo/LPUWSQBPGV) |
| `HM-2001.jpg` | Чайник электрический SteelPro | CC0 (Public Domain) | [rawpixel](https://www.rawpixel.com) |
| `HM-2002.jpg` | Набор контейнеров, 5 шт. | CC0 (Public Domain) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Plastic_food_containers_in_South_Korea.jpg) |
| `HM-2003.jpg` | Гирлянда интерьерная, 5 м | CC0 (Public Domain) | [StockSnap](https://stocksnap.io/photo/1EZ74OGYVN) |
| `SP-3001.jpg` | Коврик для йоги ProMat | CC0 (Public Domain) | [rawpixel](https://www.rawpixel.com) |
| `SP-3002.jpg` | Гантели разборные, 2х10 кг | CC0 (Public Domain) | [StockSnap](https://stocksnap.io/photo/QP7WI19WFG) |

## Учебная заметка

Обратите внимание, как картинка попадает на витрину: в базе данных хранится
**не сам файл, а путь к нему** — колонка `product_svc.products.image_url`
со значением вида `img/EL-1001.jpg`.

Так делают почти всегда: файлы лежат в файловом хранилище или в CDN,
а база хранит только ссылку. Хранить сами картинки в базе — плохая практика:
база раздувается, резервные копии становятся огромными, а отдавать файлы
через приложение медленно.

Для аналитика отсюда следует практический вопрос к любой системе с картинками:
**где физически лежат файлы, что хранится в базе и кто отвечает за их удаление,
когда товар удаляют?**
