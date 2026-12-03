# Pedagogik refleksiya

Pedagogik amaliyot uchun refleksiv kundalik. Uch xil foydalanuvchi bor:

- **Amaliyot rahbari** guruh tuzadi va taklif kodini oladi.
- **Talaba** shu kod bilan guruhga qo'shiladi. Dars tahlilini yozadi, amaliyot kunlarini belgilaydi, kasbiy o'sishini qayd etadi va e-portfolio yig'adi.
- **Mentor** shu kod bilan qo'shiladi. Talabalar darsiga kuzatuv, savol va tavsiya yozadi.

Til: o'zbekcha va ruscha. Dars tahlili namunasini (`/namuna`) ko'rish uchun kirish shart emas.

## Ishga tushirish

Node.js 22.13 yoki undan yangisi kerak (ma'lumotlar bazasi sifatida Node'ning ichki SQLite'i ishlatiladi).

```bash
npm install
npm start            # http://localhost:3000
```

## Sozlamalar (muhit o'zgaruvchilari)

| O'zgaruvchi | Vazifasi |
|---|---|
| `PORT` | Server porti (standart: 3000) |
| `DATA_DIR` | Ma'lumotlar bazasi papkasi (standart: `./data`) |
| `FOOTER_AUTHOR` | Pastki qismdagi "Ilmiy asos" muallifi |
| `NODE_ENV=production` | Cookie'larni faqat HTTPS orqali yuboradi |

## Railway'ga joylash

1. Railway'da yangi loyiha oching va shu repodan deploy qiling. **Root Directory** sifatida `pedagogik-refleksiya` ni ko'rsating.
2. **Volume** qo'shing (masalan `/data`) va `DATA_DIR=/data` o'zgaruvchisini yozing. Volume'siz har bir deploy'da ma'lumotlar o'chib ketadi.
3. `NODE_ENV=production` va `FOOTER_AUTHOR` ni qo'shing.
