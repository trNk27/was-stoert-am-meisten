# Was stört am meisten beim Ludln und hat vier Räder?

**Spielen: https://trnk27.github.io/was-stoert-am-meisten/**

Ein kleines 3D-Spiel über ein großes Problem. Rüber über die Straße, Platzerl suchen, laufen lassen. Nur nicht im Scheinwerferlicht.

| | Tastatur | Handy |
|---|---|---|
| Hüpfen | Pfeiltasten / WASD | Tippen, Wischen |
| Ludln | Leertaste halten | Halten |
| Ton | M | Lautsprecher |

Beim Wirt neben dem Start kann man sich umziehen: einfach reingehen (oder die Tür antippen).

Kühe fallen um, wenn man lang genug draufhält, und rollen beim nächsten Mal weiter. Liegt eine auf der Straße, ist Stau.

## Technik

Statische Seite ohne Build-Schritt: `index.html` auf einen Webserver legen, fertig (lokal z. B. `python3 -m http.server`).

- `src/lights.js`: Scheinwerfer als 2D-Sichtbarkeitspolygone mit echten Schatten. Dieselbe Geometrie entscheidet, ob man gesehen wird: Was dunkel aussieht, ist sicher.
- `src/world.js`: endlose, immer passierbare Welt mit Verkehr, Zügen und Jahreszeiten
- `src/models.js`: alle Modelle, als Listen farbiger Quader
- `src/outfits.js`: die Garderobe samt Stüberl
- `src/audio.js`: alle Klänge, live synthetisiert
- `src/main.js`: Spielregeln, Steuerung, Kamera

Fremdes: [three.js](https://threejs.org) (MIT), Schrift [Bagel Fat One](https://github.com/JAMO-TYPEFACE/BagelFat) (SIL OFL 1.1, siehe `assets/OFL.txt`).
