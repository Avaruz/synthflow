---
name: synthflow
description: Genera música procedural (lo-fi, synthwave) y efectos de sonido (whoosh, impact, riser, uiclick, glitch, braaam) como archivos WAV con la app SynthFlow Studio de este proyecto. Úsalo cuando haga falta una pista, un loop, stems o un SFX en audio, o para consultar los acordes y la melodía de una semilla.
---

# SynthFlow

SynthFlow Studio es un HTML de una sola página (en la raíz del proyecto) que sintetiza todo con Web Audio: sin samples, determinista por **semilla**. `scripts/synthflow.mjs` lo abre en Edge/Chrome headless, ajusta su `state` y llama a las mismas funciones de exportación que los botones, así que los WAV son idénticos a los que descargaría un usuario.

Requisitos: Node ≥ 22 y Edge o Chrome instalados. Sin `npm install`.

## Pasos

1. **Elige los parámetros** a partir de lo que se pide (tabla abajo). Si el encargo habla de ambiente ("relajado", "nocturno", "retro 80s"), tradúcelo a género, BPM y cutoff; anota la semilla que uses para poder repetir el resultado.
2. **Previsualiza** con `info` cuando importe la armonía: devuelve acordes, melodía (notas MIDI, `null` = silencio) y segundos por compás, sin renderizar.
3. **Renderiza** con `track` o `sfx`. El script imprime JSON con los parámetros finales y la ruta y tamaño de cada archivo.
4. **Hecho** cuando cada archivo pedido aparece en `files` con `bytes` > 0 y lo has nombrado al usuario con su ruta completa, junto con género, semilla y BPM.

```powershell
node .claude/skills/synthflow/scripts/synthflow.mjs info  --genre synthwave --seed 4821
node .claude/skills/synthflow/scripts/synthflow.mjs track --genre lofi --seed 4821 --bars 8 --fade --out audio
node .claude/skills/synthflow/scripts/synthflow.mjs track --genre synthwave --seconds 60 --bits 24 --stems --out audio/stems
node .claude/skills/synthflow/scripts/synthflow.mjs sfx   --type all --pitch 0.8 --out audio/sfx
```

`node .claude/skills/synthflow/scripts/synthflow.mjs` sin argumentos imprime la ayuda completa.

## Parámetros

| Opción | Rango | Efecto |
|---|---|---|
| `--genre` | `lofi` \| `synthwave` | lofi: 78 BPM, cutoff 3200, acordes de 7ª/9ª, crepitar de vinilo. synthwave: 118 BPM, cutoff 8500, Am–F–C–G, kick a negras. Se aplica primero; tus `--bpm`/`--cutoff` lo sobrescriben. |
| `--seed` | entero | Cambia la melodía principal. Misma semilla + mismos parámetros = misma pista. |
| `--bpm` | 60–145 | Tempo. |
| `--cutoff` | 400–12000 Hz | Filtro paso bajo maestro: bajo = apagado y cálido, alto = brillante. |
| `--wobble` | 0–100 | Desafinación analógica de acordes y lead. |
| `--transpose` | −5…+7 semitonos | Tonalidad. |
| `--seconds` / `--bars` | 1–600 s / 1–128 | Duración. Usa `--bars` para **loops** que encajen sin corte (1 compás = 240/BPM s). |
| `--bits` | 16 \| 24 | 16 → 44.1 kHz; 24 → 48 kHz. |
| `--fade`, `--no-normalize` | flags | Fundido de entrada/salida; desactivar la normalización de pico. |
| `--stems` | flag | 4 WAV separados: batería, bajo, acordes, melodía. |
| `--type` (sfx) | `whoosh` `impact` `riser` `uiclick` `glitch` `braaam` `all` | Efecto a renderizar. Duraciones fijas: 1.5, 2.4, 2.8, 0.35, 0.6, 2.2 s. |
| `--pitch` (sfx) | 0.5–1.8 | Multiplicador de tono del SFX. |

Los nombres de archivo los pone la app (`SynthFlow_<género>_seed<N>_…wav`, `SFX_<TIPO>_pitch<P>x.wav`): renderizar dos veces la misma configuración en la misma carpeta sobrescribe.

## Límites

- Los formatos `compressed` y `video` de la app graban en tiempo real con `MediaRecorder`; el script no los ofrece. Para MP3/OGG/MP4 convierte el WAV con `ffmpeg` si está instalado.
- El espacio/reverb de los SFX (`sfxSpace`) solo afecta a la reproducción en vivo, no a los WAV exportados.
- Si el script falla con "No encuentro Edge ni Chrome", pasa `--browser <ruta>` o define `SYNTHFLOW_BROWSER`.
