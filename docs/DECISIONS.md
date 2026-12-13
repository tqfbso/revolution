# Revolution II decisions

Choices that would be expensive to reverse. Newest last. To change one, add an entry that
supersedes it. Revolution I's log is kept in [archive/rev1/DECISIONS.md](archive/rev1/DECISIONS.md).

## 001 A clean tree for the new game (M1 spike 1, 14 December 2026)

The earlier RTS-based Revolution II code is kept on the branch `archive/v2-rts`; `v2` starts
again from an empty scene. Carried over from Revolution I, adapted: integer square root,
the seeded xorshift generator, the golden hash and four-engine check, the lint rules that
guard the simulation, CI, the Pages deploy and the content security policy.

## 002 Millimetres and 1/65536 turns

Simulation lengths are integer millimetres (V1 used Q22.10 on a 2D grid). Inside buildings
and for ballistics a millimetre is fine enough, and on a 500 m map a squared 3D distance
stays below 2^53, so plain number arithmetic stays exact. Angles are 1/65536 of a turn;
sine and cosine come from an integer table built from a Taylor series in integers, so no
engine's `Math.sin` is ever used. The simulation ticks at 20 Hz.

## 003 Defaults for the open vision questions

Fabio left the five open questions in VISION.md to their written defaults: the player
commands the Rebels' NATO-advised platoon first, single player has a tactical pause, the
camera goes from a high command view down to about ten metres behind a man, and missions
are standalone battles first. Country and city names stay placeholders until he names them.
