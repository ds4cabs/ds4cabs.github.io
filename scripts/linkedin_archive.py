#!/usr/bin/env python3
"""Import and render the public index of posts saved from the CABS LinkedIn Page."""
import argparse
from datetime import date
from html import escape
from itertools import groupby
import json
from pathlib import Path
import re
from textwrap import shorten
from unicodedata import normalize

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'linkedin/posts.json'
PAGE = 'https://www.linkedin.com/company/cabsweb/'
PERMALINK = re.compile(r'https://www\.linkedin\.com/feed/update/urn:li:activity:[0-9]+')


def sort_key(post):
    return post['date'], int(post['url'].rsplit(':', 1)[1])


def validate(post):
    if (set(post) != {'date', 'title', 'url'} or not PERMALINK.fullmatch(post['url'])
            or date.fromisoformat(post['date']).isoformat() != post['date']
            or not post['title'].strip() or re.search(r'\S+@\S+|/admin/', post['title'])):
        raise ValueError(f'Invalid public LinkedIn index entry: {post.get("url", "missing URL")}')
    return post


def load_posts():
    entries = [validate(post) for post in json.loads(DATA.read_text(encoding='utf-8'))]
    if not entries or len({p['url'] for p in entries}) != len(entries):
        raise ValueError('LinkedIn index must contain distinct posts')
    if entries != sorted(entries, key=sort_key, reverse=True):
        raise ValueError('LinkedIn posts must be sorted newest first')
    return entries


def import_notes(directory):
    found = {}
    for note in sorted(directory.glob('*.md')):
        opening, separator, tail = note.read_text(encoding='utf-8').partition('---\n')
        if opening or not separator:
            continue
        metadata, closing, _ = tail.partition('\n---')
        if not closing:
            continue
        fields = dict(line.split(': ', 1) for line in metadata.splitlines() if ': ' in line)
        if fields.get('source') != 'LinkedIn company page 18223336':
            continue
        title = shorten(normalize('NFKC', json.loads(fields['title'])), width=170, placeholder='…')
        post = validate({'date': fields['date'], 'title': title, 'url': json.loads(fields['url'])})
        if post['url'] in found and found[post['url']] != post:
            raise ValueError(f'Conflicting entries for {post["url"]}')
        found[post['url']] = post
    if not found:
        raise ValueError('No CABS LinkedIn Page notes found; index was not changed')
    previous = {p['url']: p for p in load_posts()} if DATA.exists() else {}
    entries = sorted((previous | found).values(), key=sort_key, reverse=True)
    DATA.parent.mkdir(parents=True, exist_ok=True)
    DATA.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{len(found)} distinct posts found in the saved notes; {len(entries)} retained in the public index')


def render_archive():
    entries = load_posts()
    date_label = lambda day: date.fromisoformat(day).strftime('%b %d, %Y')
    sections = []
    jump = []
    for year, group in groupby(entries, key=lambda p: p['date'][:4]):
        jump.append(f'<a href="#year-{year}">{year}</a>')
        rows = []
        for post in group:
            day = post['date']
            rows.append(f'''<article class="news-row">
  <p class="news-row-meta"><time datetime="{day}">{date_label(day)}</time></p>
  <h3 class="news-row-body"><a href="{post['url']}">{escape(post['title'])}</a></h3>
</article>''')
        sections.append(f'<section class="news-archive" aria-labelledby="year-{year}"><h2 id="year-{year}">{year}</h2>\n' + '\n'.join(rows) + '\n</section>')
    return f'''<header class="news-heading">
  <p class="news-meta">Chinese American Biopharmaceutical Society</p>
  <h1>CABS LinkedIn archive</h1>
  <p>{len(entries)} saved posts · {date_label(entries[-1]['date'])} – {date_label(entries[0]['date'])}. This is a snapshot, not a live feed.</p>
  <p><a href="{PAGE}">Visit CABS on LinkedIn</a> for the latest updates. Select a title below to open the original post.</p>
  <nav class="news-jump" aria-label="Browse by year"><a href="../news/">DS4CABS News</a>{''.join(jump)}</nav>
</header>
''' + '\n'.join(sections)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('notes_directory', type=Path)
    args = parser.parse_args()
    try:
        import_notes(args.notes_directory)
    except (ValueError, OSError, KeyError) as exc:
        parser.exit(1, f'LinkedIn import failed: {exc}\n')
