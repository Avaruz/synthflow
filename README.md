# SynthFlow Studio

Generador de música procedural (lo-fi y synthwave) y efectos de sonido, hecho al 100 % con Web Audio API: sin samples externos y determinista por semilla.

## Uso

Abre `SynthFlow Studio · música y efectos.html` en el navegador.

- **Espacio**: reproducir / detener la pista.
- **1–6**: disparar los SFX (whoosh, impact, riser, uiclick, glitch, braaam).
- **Exportar**: WAV 16/24 bits, loops por compases, stems separados, audio comprimido o vídeo.

## Skill para agentes

`.claude/skills/synthflow/` es un skill de Claude Code que permite a un agente renderizar pistas y SFX a WAV desde la línea de comandos, sin interfaz (Node ≥ 22 + Edge o Chrome, sin dependencias):

```sh
node .claude/skills/synthflow/scripts/synthflow.mjs track --genre synthwave --seed 4821 --bars 8 --out audio
node .claude/skills/synthflow/scripts/synthflow.mjs sfx --type all --out audio/sfx
```

Consulta [SKILL.md](.claude/skills/synthflow/SKILL.md) para todos los parámetros.
