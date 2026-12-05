#!/usr/bin/env python3
"""Builds the game's audio in public/audio/ from the raw clips in sounds/.

Sound effects: leading silence trimmed, peak-normalized, mono 96 kbps.
An entry can also cut a section out of a longer clip (start/end, in seconds)
or be a tight UI sound (cap: silence trimmed at both ends, then cut to that length).
Music: stereo 112 kbps, loudness left as authored.
Run from the repo root: python3 scripts/build_audio.py
"""
import os, re, subprocess, sys

SRC, OUT = 'sounds', 'public/audio'

SFX = {
    'elf-lift-single-1': 'a_disgruntled_christ_#2-1796503810134.mp3',
    'elf-lift-single-2': 'a_disgruntled_startl_#2-1796503810130.mp3',
    'elf-lift-single-3': 'a_disgruntled_startl_#3-1796503810133.mp3',
    'elf-lift-group-1': 'a_group_of_disgruntl_#3-1796503810135.mp3',
    'elf-lift-group-2': 'a_group_of_disgruntl_#4-1796503810136.mp3',
    'cottage-destroyed': 'building_being_destr_#3-1796503814123.mp3',
    'outhouse-destroyed': 'building_being_destr_#3-1796503814124.mp3',
    'elves-explode': 'elves-exploded.mp3',
    'fart-cloud-cover': 'giant_gross_cloud_wo_#4-1796503814124.mp3',
    'fart-cloud-start': 'group_of_christmas_e_#2-1796503814125.mp3',
    'elves-fart': 'simultaneous_group_o_#1-1796503814125.mp3',
    'elves-scream-1': 'group_of_elves_comic_#4-1796503814129.mp3',
    'elves-scream-2': 'group_of_high_pitche_#1-1796503814122.mp3',
    'elves-scream-3': 'group_of_high_pitche_#2-1796503814123.mp3',
    'elves-scream-long': 'group_of_high_pitche_#4-1796505757736.mp3',
    'elf-scream-single': 'high_pitched_old_chr_#4-1796505794069.mp3',
    'gutter-laugh-group': 'group_of_high_pitche_#1-1796503810137.mp3',
    'gutter-laugh-single': 'group_of_high_pitche_#2-1796503810138.mp3',
    'miss-laugh-group-1': 'Group_of_high_pitche_#2-1796503814126.mp3',
    'miss-laugh-group-2': 'Group_of_high_pitche_#3-1796503814126.mp3',
    'miss-laugh-single': 'high_pitched_Christm_#1-1796503814126.mp3',
    'taunt-all-you-got': 'High_pitched_Christm_#4-1796503814128.mp3',
    'dance-music-1': 'instrumental_christm_#4-1796503810139.mp3',
    'dance-music-2': 'instrumental_funk_da_#1-1796503810138.mp3',
    'dance-music-3': 'instrumental_funk_da_#3-1796503810139.mp3',
    'ball-roll': 'bowling_ball_rolling_#4-1796505189277.mp3',
    'elf-oof-1': 'high_pitched_old_elf_#3-1796505384487.mp3',
    'elf-oof-2': 'high_pitched_old_man_#2-1796505445755.mp3',
    'elf-oof-3': 'high_pitched_elf_get_#2-1796505468732.mp3',
    'elves-run-for-it': 'group_of_christmas_e_#2-1796507089632.mp3',
    # The clip is a thud, a roll and a pin crash: only the thud is used
    'ball-thud': {'src': 'Bowling_ball_rolling_#4-1796507542199.mp3', 'start': 0.13, 'end': 0.68},
    'ball-impact-1': 'generated/raw/ball-impact-v1.mp3',
    'ball-impact-2': 'generated/raw/ball-impact-v2.mp3',
    'ball-impact-3': 'generated/raw/ball-impact-v3.mp3',
    'strike-jingle': 'generated/raw/strike-jingle-v3.mp3',
    'spare-jingle': 'generated/raw/strike-jingle-v1.mp3',
    'start-game-jingle': 'generated/raw/spare-jingle-v1.mp3',
    'pinsetter-sweep': 'generated/raw/pinsetter-sweep-v3.mp3',
    'game-over-fanfare': 'generated/raw/game-over-fanfare-v3.mp3',
    'ui-click': {'src': 'generated/raw/ui-click-v2.mp3', 'cap': 0.25},
    'ui-aim-lock': {'src': 'generated/raw/ui-aim-lock-v1.mp3', 'cap': 0.35},
    'ui-turn-chime': {'src': 'generated/raw/ui-turn-chime-v2.mp3', 'cap': 0.8},
}
MUSIC = {
    'music-splash': 'Elf Bowling Shuffle.mp3',
    'music-game-1': 'Crooked Lane Shuffle.mp3',
    'music-game-2': 'Crooked Elf Shuffle.mp3',
}
PEAK_DB = -2.5
TRIM = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.01'
FADE_OUT = 'areverse,afade=t=in:d=0.04,areverse'


def run(args):
    return subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-y'] + args, capture_output=True, text=True)


def peak(path, pre):
    out = run(['-i', path, '-af', pre + ',volumedetect', '-f', 'null', '-']).stderr
    return float(re.search(r'max_volume: (-?[\d.]+) dB', out).group(1))


os.makedirs(OUT, exist_ok=True)
for name, entry in SFX.items():
    entry = {'src': entry} if isinstance(entry, str) else entry
    src = os.path.join(SRC, entry['src'])
    if 'start' in entry:
        shape = f"atrim={entry['start']}:{entry['end']},asetpts=PTS-STARTPTS,{FADE_OUT}"
    elif 'cap' in entry:
        # Quiet takes need the gain first, or the silence trim would remove the whole clip
        lift = PEAK_DB - peak(src, 'anull')
        shape = f"volume={lift:.1f}dB,{TRIM},areverse,{TRIM},areverse,atrim=0:{entry['cap']},{FADE_OUT}"
    else:
        shape = TRIM
    gain = PEAK_DB - peak(src, shape)
    r = run(['-i', src, '-af', f'{shape},volume={gain:.1f}dB', '-ac', '1', '-ar', '44100',
             '-c:a', 'libmp3lame', '-b:a', '96k', '-map_metadata', '-1', f'{OUT}/{name}.mp3'])
    if r.returncode: sys.exit(r.stderr)
for name, raw in MUSIC.items():
    r = run(['-i', os.path.join(SRC, raw), '-vn', '-ac', '2', '-ar', '44100',
             '-c:a', 'libmp3lame', '-b:a', '112k', '-map_metadata', '-1', f'{OUT}/{name}.mp3'])
    if r.returncode: sys.exit(r.stderr)
total = sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT))
print(f'{len(SFX) + len(MUSIC)} files, {total / 1048576:.1f} MB in {OUT}')
