"""Synthetic PDF regression. Requires Python playwright, pymupdf, Chromium with Japanese fonts and Node 22+."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

import fitz
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
MODES = ('venue-public', 'team-public', 'operations-internal')
PRIVATE = ('内部地域', '内部ブロック', '内部審査', '内部パレード区分', '内部サブ区分',
           '内部配慮', '内部備考', '内部警告', '内部編集者', '内部環境', '内部変更メモ', '他イベント非表示')
TEAM = re.compile(r'合成チーム\d{3}')
TIME = re.compile(r'(?m)^(\d{2}:\d{2})\s*$')


def clock(minute):
    return f'{minute // 60:02}:{minute % 60:02}'


def validate(path, mode, source):
    s, stamp = source['snapshot'], source['stamp']['edition']
    entries = s['entries']
    names = {e['entry']['id']: TEAM.match(e['team']['name']).group() for e in entries}
    placed = [e for e in entries if e['appearances']]
    with fitz.open(path) as pdf:
        texts = [p.get_text() for p in pdf]
        text = '\n'.join(texts)
        compact = re.sub(r'\s+', '', text)
        for i, page in enumerate(pdf, 1):
            width, height = page.rect.width, page.rect.height
            expected = (595, 842) if mode == 'team-public' else (842, 595)
            assert abs(width - expected[0]) < 2 and abs(height - expected[1]) < 2
            assert f'{i} / {len(pdf)}' in texts[i-1], (mode, i, 'page counter')
            for word in page.get_text('words'):
                assert word[0] >= 0 and word[1] >= 0 and word[2] <= width + 1 and word[3] <= height + 1, (mode, i, word)
        assert '\ufffd' not in text
        assert '第 007 版' in text and '2026/11/28 09:00:00 JST' in text
        assert stamp['versionId'][:8] in text and stamp['snapshotSha256'][:12] in text
        assert all(re.sub(r'\s+', '', v['name']) in compact for v in s['event']['venues'])
        assert entries[0]['team']['name'] in compact
        if mode != 'operations-internal':
            assert not any(x in compact for x in PRIVATE)
            assert stamp['versionId'] not in text and stamp['snapshotSha256'] not in text
            assert '合成チーム083' not in text
        if mode == 'venue-public':
            assert Counter(TEAM.findall(text)) == Counter(names[e['entry']['id']] for e in placed for _ in e['appearances'])
            rows = list(TIME.finditer(text))
            expected = {}
            for slot in s['slots']:
                if slot['occupancy']['kind'] == 'entry':
                    expected.setdefault(clock(slot['minute']), []).append(names[slot['occupancy']['entryId']])
            assert [m.group(1) for m in rows] == [clock(m) for m in sorted({x['minute'] for x in s['slots']})]
            for i, row in enumerate(rows):
                end = rows[i+1].start() if i+1 < len(rows) else len(text)
                assert TEAM.findall(text[row.end():end]) == expected.get(row.group(1), []), row.group(1)
            assert '開会式' in text
        elif mode == 'team-public':
            assert Counter(TEAM.findall(text)) == Counter(names[e['entry']['id']] for e in placed)
            rows = list(TEAM.finditer(text))
            for i, (row, e) in enumerate(zip(rows, placed)):
                end = rows[i+1].start() if i+1 < len(rows) else len(text)
                expected_times = [clock(a['minute']) for v in s['event']['venues'] for a in e['appearances'] if a['venueId'] == v['id']]
                assert TIME.findall(text[row.end():end]) == expected_times, row.group()
            assert '調整中' in text and '不参加' in text
        else:
            assert all(name in text for name in names.values())
            assert stamp['versionId'] in text and stamp['snapshotSha256'] in text
            assert all(x in compact for x in ('内部配慮', '内部備考', '内部編集者', '未配置一覧', '警告一覧'))
            assert text.count('内部警告') == len(s['warnings'])
            assert f'チーム {len(entries)} ／ 配置 {stamp["counts"]["placements"]} ／ 未配置 {sum(map(len,s["waiting"].values()))} ／ 警告 {len(s["warnings"])}' in text
        print(f'{mode}: {len(pdf)} pages, PDF assertions PASS')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('--chromium', default=os.getenv('CHROMIUM_PATH'))
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    source = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import {fixture} from './tests/report/fixture.mjs'; console.log(JSON.stringify(fixture()))"], cwd=ROOT))
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as p:
        subprocess.run(['node', '--experimental-strip-types', 'tests/report/generate.mjs', directory], cwd=ROOT, check=True)
        browser = p.chromium.launch(executable_path=args.chromium, headless=True)
        print('Chromium', browser.version)
        for mode in MODES:
            page = browser.new_page()
            page.set_content((Path(directory) / f'{mode}.html').read_text(encoding='utf-8'))
            page.evaluate('document.fonts.ready')
            path = output / f'{mode}.pdf'
            page.pdf(path=path, prefer_css_page_size=True, print_background=True)
            page.close()
            validate(path, mode, source)
        browser.close()


if __name__ == '__main__':
    main()
