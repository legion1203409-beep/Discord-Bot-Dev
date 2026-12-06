# Cronica Cenușii

Site separat de promovare: listează serverele Discord postate în canalul ales din panoul botului.
Nu are dependențe și nu are build: `server.mjs` servește `public/` și trece doar
`/api/promo/listings` (și `/api/promo/listings/:id`) spre botul care are datele.

## Pornire

```
API_ORIGIN=https://adresa-botului PORT=3000 node artifacts/cronica/server.mjs
```

- `API_ORIGIN`: adresa publică a botului (api-server). Fără ea, site-ul răspunde 503 la listă.
- `PORT`: implicit 3000.

Pe Replit, într-un proiect separat: comanda de rulare de mai sus, cu `API_ORIGIN` ca secret/variabilă.

## GitHub Pages (fără Replit)

`.github/workflows/cronica-pages.yml` publică `artifacts/cronica/public` pe GitHub Pages la fiecare push pe `main`.
Pași, o singură dată: Settings → Pages → Source: **GitHub Actions**. Adresa va fi
`https://legion1203409-beep.github.io/Discord-Bot-Dev/`.
Datele vin de la adresa din `public/config.js` (acum `https://codelinked.app`); botul are deja CORS deschis.
