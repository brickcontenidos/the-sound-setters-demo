# The Sound Setters — Demo Web Autocontenida (`DEMO_WEB_v001`)

> **Demo en desarrollo** — Empaquetado estático listo para revisión y publicación futura en GitHub Pages. No modifica originales, maestras ni el WAV oficial.

---

## 1. Qué incluye esta demo
- **Pantalla inicial** con flyer vintage, aviso **"Demo en desarrollo"** y botones **🥊 Jugar** y **🎬 Ver demo** (el audio inicia únicamente tras el clic del usuario).
- **Modo Jugar (2 jugadores local en teclado):** integra el motor determinista a 120 Hz y controles configurables del prototipo (Jackie: `A/D`, `F` jab, `G` recto, `S` bloqueo · Ken: `←/→`, `J` jab, `K` recto, `L` bloqueo), barra de controles visible, celebración en banda al terminar un round y descarga de **Replay JSON**.
- **Modo Ver demo:** secuencia automática `Ring → Banda → Ring → Banda` (30.5 s) en **Variante B + Modo Presentación** como vista principal, más acceso al **Tramo Musical (38.4–48.0 s)** con Yami y Ramiro sincronizados al audio y encuadres de revisión.
- **Controles globales:** **Reinicio**, **volumen (0–100%) + silencio**, panel desplegable **⚙ Opciones** (Variante B/A, comparación A/B de banda, guías de dirección, reasignación de teclas y **exportación JSON** de configuración y replays sin servidor).

---

## 2. Audio MP3 y verificación de sincronía contra el WAV oficial
- **Copia MP3 generada:** `assets/audio/sound_setters_demo.mp3` (192 kbps CBR, 44.1 kHz estéreo, `5.63 MB`, con encabezado Xing/LAME). El WAV oficial (`62.08 MB`) permanece intacto fuera de esta carpeta.
- **Comprobación acústica contra el WAV oficial (correlación cruzada de muestras):**
  - Duración WAV: `246.000 s` (`10,848,600` muestras) vs Duración MP3: `246.000 s` (`10,848,600` muestras) → diferencia `0.000 ms`.
  - Primer transitorio (> 0.01): `852.540 ms` en WAV vs `852.540 ms` en MP3 (`0.000 ms`).
  - Desfase en ventanas `0.5 s`, `38.4 s` (tramo musical) y `180.0 s`: **`0 muestras (0.000 ms)`**, correlación `0.99978 – 0.99994`.
  - En Chrome real servido de forma estática: `audio.duration = 246.00 s`, audio pausado antes del clic y reproduciéndose limpiamente tras el clic.

---

## 3. Verificación estática ejecutada
Probado sirviendo únicamente `DEMO_WEB_v001/` con un servidor HTTP estático puro montado bajo la subruta `/the-sound-setters-demo/` (sin `server.mjs` ni acceso a carpetas vecinas):
- **0 rutas absolutas (`/assets/...`) ni referencias externas.**
- **124 peticiones servidas, 0 errores 404** (98 imágenes + JSONs + módulos JS + MP3).
- Verificados en Chrome real: pantalla inicial, inicio de sonido tras clic, volumen, cámaras (`Banda`, `Yami`, `Auto`), reinicio, modo **Jugar** con eventos reales de teclado y exportación de replay.

---

## 4. Instrucciones concretas para publicar en GitHub Pages

> Todavía no se creó ni publicó ningún repositorio. Cuando definan el repositorio en GitHub (público o privado), existen dos formas directas:

### Opción A — Repositorio dedicado solo a la demo (raíz `/`)
1. Crear un repositorio vacío en GitHub (por ejemplo `sound-setters-demo`).
2. Copiar **el contenido completo de `DEMO_WEB_v001/`** (incluidos `index.html`, `.nojekyll`, `assets/`, `data/` y `src/`) a la raíz del repositorio:
   ```powershell
   cd ruta\a\tu\repo-clonado
   Copy-Item -Recurse -Force "C:\Users\juanb\OneDrive\Escritorio\SOUND SETTERS\DEMO_WEB_v001\*" .
   git add .
   git commit -m "Publicar DEMO_WEB_v001"
   git push -u origin main
   ```
3. En GitHub ir a **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / carpeta `/ (root)` → **Save**.
4. En ~1–2 minutos quedará publicada en `https://<tu-usuario>.github.io/<nombre-del-repositorio>/`.

### Opción B — Subcarpeta `docs/` dentro de un repositorio existente
1. Copiar el contenido de `DEMO_WEB_v001/` dentro de una carpeta `docs/` del repositorio y hacer `git push`.
2. En **Settings → Pages**, elegir **Branch:** `main` / carpeta `/docs` → **Save**.

### Prueba local rápida sin `server.mjs`
```powershell
# Desde la carpeta padre o dentro de DEMO_WEB_v001:
python -m http.server 8080 --directory DEMO_WEB_v001
# Abrir: http://127.0.0.1:8080/
```

---

## 5. Limitaciones observadas
1. **Computadora con teclado:** diseñada y probada para escritorio con teclado físico; **no incluye controles táctiles ni compatibilidad móvil verificada**.
2. **Peso inicial de descarga (~55.7 MB):** al usar spritesheets y capas PNG de grabado en alta definición (~49.9 MB en 98 PNG + 5.6 MB en MP3), la primera carga en conexiones lentas puede tardar unos segundos (luego queda cacheada por el navegador).
3. **Guardado estático:** al no haber servidor en GitHub Pages, la configuración editada y los replays grabados se exportan como archivos `.json` descargables en lugar de guardarse en disco automáticamente.
4. **Assets provisionales:** salvo `KEN_JAB_v006` y la Bailarina `v009`, los sprites de combate (`v004/v005`) y los despieces de banda (`v004`) son provisionales de desarrollo; al terminar un round no se simulan caídas falsas.
5. **Política de audio de navegadores:** el sonido requiere siempre un clic inicial del usuario en `Jugar`, `Ver demo` o `Reproducir`.

---

## 6. Tamaño total y listado de archivos incluidos

- **Total empaquetado (sin contar este `LEEME`):** **125 archivos · 55.70 MB** (excluye maestras 2400×3000, WAV de 62 MB, renders MP4, perfiles temporales y capturas de auditoría).

### Resumen por carpeta
| Carpeta | Archivos | Tamaño |
|---|---:|---:|
| `(raíz)` | 2 | 0.01 MB |
| `assets/audio` | 1 | 5.63 MB |
| `assets/bailarina_v007` | 22 | 0.87 MB |
| `assets/bailarina_v009` | 11 | 0.38 MB |
| `assets/banda_despieces` | 26 | 7.92 MB |
| `assets/boxeadores` | 13 | 10.19 MB |
| `assets/ken_jab_v006` | 1 | 1.26 MB |
| `assets/presentacion` | 8 | 4.13 MB |
| `assets/publico_ciclo` | 4 | 1.28 MB |
| `assets/recinto_capas` | 4 | 4.23 MB |
| `assets/ring` | 8 | 18.91 MB |
| `assets/vfx` | 4 | 0.69 MB |
| `data/assets_manifest.json` | 1 | 0.04 MB |
| `data/musical_excerpt_v001.json` | 1 | 0.00 MB |
| `data/rules_default.json` | 1 | 0.00 MB |
| `data/venue_config_v2.json` | 1 | 0.01 MB |
| `data/venue_config.json` | 1 | 0.01 MB |
| `src/audio` | 1 | 0.01 MB |
| `src/render` | 1 | 0.00 MB |
| `src/sim` | 5 | 0.03 MB |
| `src/ui` | 2 | 0.02 MB |
| `src/venue` | 6 | 0.08 MB |
| `src/web` | 1 | 0.01 MB |

### Listado completo de archivos incluidos
- `.nojekyll` (0.0 KB)
- `assets/audio/sound_setters_demo.mp3` (5.63 MB)
- `assets/bailarina_v007/catalogo_v007.json` (9.1 KB)
- `assets/bailarina_v007/FALDA_01_erguida.png` (59.2 KB)
- `assets/bailarina_v007/FALDA_02_intermedia_1.png` (65.0 KB)
- `assets/bailarina_v007/FALDA_03_intermedia_2.png` (67.8 KB)
- `assets/bailarina_v007/FALDA_04_baja.png` (68.8 KB)
- `assets/bailarina_v007/FALDA_05_apoyo_der_izq_arriba.png` (77.8 KB)
- `assets/bailarina_v007/FALDA_06_cruce_toque_punta.png` (72.4 KB)
- `assets/bailarina_v007/FALDA_07_push_pull.png` (95.5 KB)
- `assets/bailarina_v007/PIERNA_DER_01_erguida.png` (22.4 KB)
- `assets/bailarina_v007/PIERNA_DER_02_intermedia_1.png` (24.0 KB)
- `assets/bailarina_v007/PIERNA_DER_03_intermedia_2.png` (24.9 KB)
- `assets/bailarina_v007/PIERNA_DER_04_baja.png` (27.0 KB)
- `assets/bailarina_v007/PIERNA_DER_05_apoyo_der_izq_arriba.png` (27.8 KB)
- `assets/bailarina_v007/PIERNA_DER_06_cruce_toque_punta.png` (22.4 KB)
- `assets/bailarina_v007/PIERNA_DER_07_push_pull.png` (33.6 KB)
- `assets/bailarina_v007/PIERNA_IZQ_01_erguida.png` (24.2 KB)
- `assets/bailarina_v007/PIERNA_IZQ_02_intermedia_1.png` (24.6 KB)
- `assets/bailarina_v007/PIERNA_IZQ_03_intermedia_2.png` (25.1 KB)
- `assets/bailarina_v007/PIERNA_IZQ_04_baja.png` (26.2 KB)
- `assets/bailarina_v007/PIERNA_IZQ_05_apoyo_der_izq_arriba.png` (27.9 KB)
- `assets/bailarina_v007/PIERNA_IZQ_06_cruce_toque_punta.png` (33.1 KB)
- `assets/bailarina_v007/PIERNA_IZQ_07_push_pull.png` (34.7 KB)
- `assets/bailarina_v009/alineacion_v009.json` (3.6 KB)
- `assets/bailarina_v009/CABEZA_01_sonrisa_abierta.png` (17.0 KB)
- `assets/bailarina_v009/CABEZA_02_sonrisa_suave.png` (16.7 KB)
- `assets/bailarina_v009/CABEZA_03_ojos_cerrados.png` (16.7 KB)
- `assets/bailarina_v009/TORSO_01_erguida.png` (42.4 KB)
- `assets/bailarina_v009/TORSO_02_intermedia_1.png` (42.7 KB)
- `assets/bailarina_v009/TORSO_03_intermedia_2.png` (43.1 KB)
- `assets/bailarina_v009/TORSO_04_baja.png` (42.5 KB)
- `assets/bailarina_v009/TORSO_05_apoyo_der_izq_arriba.png` (53.8 KB)
- `assets/bailarina_v009/TORSO_06_cruce_toque_punta.png` (54.1 KB)
- `assets/bailarina_v009/TORSO_07_push_pull.png` (61.0 KB)
- `assets/banda_despieces/CHICHO/01_chicho_piernas_fijas.png` (402.3 KB)
- `assets/banda_despieces/CHICHO/02_chicho_torso_trompeta.png` (539.0 KB)
- `assets/banda_despieces/CHIQUI/01_chiqui_teclado_piernas_fijo.png` (545.1 KB)
- `assets/banda_despieces/CHIQUI/02_chiqui_torso_cabeza.png` (325.9 KB)
- `assets/banda_despieces/CHIQUI/03_chiqui_brazo_izq.png` (62.6 KB)
- `assets/banda_despieces/CHIQUI/04_chiqui_brazo_der.png` (130.4 KB)
- `assets/banda_despieces/DANILO/01_danilo_piernas_fijas.png` (281.3 KB)
- `assets/banda_despieces/DANILO/02_danilo_torso_saxo.png` (511.7 KB)
- `assets/banda_despieces/NACHO/01_nacho_teclado_piernas_fijo.png` (566.0 KB)
- `assets/banda_despieces/NACHO/02_nacho_torso_cabeza.png` (335.9 KB)
- `assets/banda_despieces/NACHO/03_nacho_brazo_izq.png` (54.6 KB)
- `assets/banda_despieces/NACHO/04_nacho_brazo_der.png` (130.0 KB)
- `assets/banda_despieces/pivotes_7_musicos_v004.json` (8.5 KB)
- `assets/banda_despieces/RAMIRO/01_ramiro_cuerpo_base.png` (741.3 KB)
- `assets/banda_despieces/RAMIRO/02_ramiro_cabeza.png` (95.1 KB)
- `assets/banda_despieces/RAMIRO/03_ramiro_guitarra.png` (391.3 KB)
- `assets/banda_despieces/RAMIRO/04_ramiro_antebrazo_rasgueo.png` (92.6 KB)
- `assets/banda_despieces/RAMIRO/05_ramiro_microfono_fijo.png` (269.5 KB)
- `assets/banda_despieces/YAMI/01_yami_bateria_fija.png` (1.10 MB)
- `assets/banda_despieces/YAMI/02_yami_torso_cabeza.png` (267.4 KB)
- `assets/banda_despieces/YAMI/03_yami_brazo_der_baqueta.png` (136.1 KB)
- `assets/banda_despieces/YAMI/04_yami_brazo_izq_baqueta.png` (61.5 KB)
- `assets/banda_despieces/YAMI/05_yami_platillo_izq.png` (56.9 KB)
- `assets/banda_despieces/YAMI/06_yami_platillo_der.png` (39.0 KB)
- `assets/banda_despieces/YUNI/01_yuni_cuerpo_bajo_base.png` (834.0 KB)
- `assets/banda_despieces/YUNI/02_yuni_mano_pulsacion.png` (98.1 KB)
- `assets/boxeadores/JACKIE/jackie_avance_sheet.png` (952.1 KB)
- `assets/boxeadores/JACKIE/jackie_bloqueo_alto_sheet.png` (619.1 KB)
- `assets/boxeadores/JACKIE/jackie_golpe_cabeza_sheet.png` (516.9 KB)
- `assets/boxeadores/JACKIE/jackie_guardia_viva_sheet.png` (642.6 KB)
- `assets/boxeadores/JACKIE/jackie_jab_sheet.png` (1.30 MB)
- `assets/boxeadores/JACKIE/jackie_recto_sheet.png` (804.9 KB)
- `assets/boxeadores/JACKIE/jackie_retroceso_sheet.png` (993.7 KB)
- `assets/boxeadores/KEN/ken_avance_sheet.png` (1007.9 KB)
- `assets/boxeadores/KEN/ken_bloqueo_alto_sheet.png` (650.4 KB)
- `assets/boxeadores/KEN/ken_golpe_cabeza_sheet.png` (546.1 KB)
- `assets/boxeadores/KEN/ken_guardia_viva_sheet.png` (644.5 KB)
- `assets/boxeadores/KEN/ken_recto_sheet.png` (743.2 KB)
- `assets/boxeadores/KEN/ken_retroceso_sheet.png` (988.8 KB)
- `assets/ken_jab_v006/ken_jab_v006_packed_atlas.png` (1.26 MB)
- `assets/presentacion/01_flyer_original_1920x1080_v005.png` (4.11 MB)
- `assets/presentacion/05_cartel_round_base_v005.png` (2.9 KB)
- `assets/presentacion/05_hud_barra_relleno_jackie_v005.png` (0.3 KB)
- `assets/presentacion/05_hud_barra_relleno_ken_v005.png` (0.3 KB)
- `assets/presentacion/05_hud_marco_barras_sin_round_v005.png` (7.0 KB)
- `assets/presentacion/05_round_digito_1_v005.png` (0.7 KB)
- `assets/presentacion/05_round_digito_2_v005.png` (1.4 KB)
- `assets/presentacion/05_round_digito_3_v005.png` (1.5 KB)
- `assets/publico_ciclo/publico_01_reposo.png` (316.4 KB)
- `assets/publico_ciclo/publico_02_balanceo.png` (312.3 KB)
- `assets/publico_ciclo/publico_03_brazos_elevados.png` (329.3 KB)
- `assets/publico_ciclo/publico_04_celebracion.png` (348.9 KB)
- `assets/recinto_capas/02_publico_fila_trasera.png` (1.34 MB)
- `assets/recinto_capas/03_publico_fila_media.png` (1.29 MB)
- `assets/recinto_capas/04_piso_perspectiva.png` (1.58 MB)
- `assets/recinto_capas/05_siluetas_primer_termino_laterales.png` (18.8 KB)
- `assets/ring/01_fondo.png` (9.64 MB)
- `assets/ring/02_luces.png` (953.8 KB)
- `assets/ring/03_publico.png` (3.28 MB)
- `assets/ring/04_cuerdas_traseras.png` (640.0 KB)
- `assets/ring/05_postes.png` (550.0 KB)
- `assets/ring/06_lona.png` (3.09 MB)
- `assets/ring/07_cuerdas_delanteras.png` (606.1 KB)
- `assets/ring/08_campana_completa.png` (221.9 KB)
- `assets/vfx/bloqueo_sheet.png` (43.0 KB)
- `assets/vfx/impacto_fuerte_sheet.png` (455.9 KB)
- `assets/vfx/impacto_leve_sheet.png` (175.5 KB)
- `assets/vfx/trazo_golpe_sheet.png` (30.7 KB)
- `data/assets_manifest.json` (42.6 KB)
- `data/musical_excerpt_v001.json` (4.5 KB)
- `data/rules_default.json` (3.3 KB)
- `data/venue_config_v2.json` (7.1 KB)
- `data/venue_config.json` (6.9 KB)
- `index.html` (6.9 KB)
- `src/audio/audio_sync.js` (8.4 KB)
- `src/render/asset_loader.js` (2.8 KB)
- `src/sim/actions.js` (3.9 KB)
- `src/sim/engine.js` (14.0 KB)
- `src/sim/hash.js` (1.9 KB)
- `src/sim/replay.js` (9.5 KB)
- `src/sim/rng.js` (0.6 KB)
- `src/ui/demo_app.js` (20.1 KB)
- `src/ui/input_manager.js` (3.6 KB)
- `src/venue/band_performance.js` (7.6 KB)
- `src/venue/band_renderer.js` (10.4 KB)
- `src/venue/camera25d.js` (4.5 KB)
- `src/venue/dancer_v009_renderer.js` (5.9 KB)
- `src/venue/sequence_controller.js` (20.5 KB)
- `src/venue/venue_renderer.js` (28.8 KB)
- `src/web/styles.css` (7.0 KB)
