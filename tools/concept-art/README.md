# concept-art

Throwaway script that renders the concept images in `docs/renders`. It is not game code.

```
npm install
python3 -m http.server 8765 &
./shoot.sh out/night.png "shot=night"      # also: sun, moss, lineup, inter
./shoot.sh out/iso.png "shot=iso&mood=sun&recipe=towers&seed=88"
./shoot.sh out/raw.png "shot=night&raw=1"  # without the retro pass
./shoot.sh out/lo.png "shot=sun&lo=1"       # older chunky 480x270 look
```
