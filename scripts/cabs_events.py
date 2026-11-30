#!/usr/bin/env python3
"""Refresh and render an index of public CABS Events & News posts."""
from datetime import date, datetime
from html import escape
import json
from pathlib import Path
import re
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'events/posts.json'
HOME = 'https://www.cabsweb.org/'
EVENTS = urljoin(HOME, '/events/')
LINK = re.compile(r'https://www\.cabsweb\.org/events/(\d+)/[^\s"<>?#]+')
SECTIONS = {'upcoming': 'Upcoming events', 'recent': 'Recent events', 'other': 'More event posts'}


def refresh():
    from bs4 import BeautifulSoup  # Needed for refreshing the snapshot, not building the site.

    def fetch(url):
        with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=20) as response:
            if response.url != url:
                raise ValueError(f'Unexpected redirect from {url} to {response.url}')
            return BeautifulSoup(response.read(), 'html.parser')

    def tabs(page):
        groups = {}
        for pane in page.select('.tab-content > .tab-pane[id]'):
            tab = page.select_one(f'.nav-tabs a[href="#{pane["id"]}"]')
            if tab:
                groups[tab.get_text(' ', strip=True).lower()] = pane
        return groups

    home, events = tabs(fetch(HOME)), tabs(fetch(EVENTS))
    groups = {'upcoming': [(home, 'upcoming events'), (events, 'upcoming')],
              'recent': [(home, 'recent events'), (events, 'recent events')]}
    entries = {}

    def collect(pane, section, category):
        count = 0
        for link in pane.select('a[href]'):
            url = urljoin(HOME, link['href'])
            title = link.get_text(' ', strip=True)
            if (match := LINK.fullmatch(url)) and title:
                entries.setdefault(match[1], {'section': section, 'category': category, 'title': title, 'url': url})
                count += 1
        return count

    # Preserve the official section ordering; prioritize Upcoming then Recent when a post appears in several tabs.
    for section, sources in groups.items():
        for source, name in sources:
            if name not in source:
                raise ValueError(f'Public CABS tab missing: {name}')
            if not collect(source[name], section, '') and section == 'recent':
                raise ValueError('CABS Recent Events tab contained no public event links')
    for name, pane in events.items():
        if name not in {'upcoming', 'recent events'}:
            label = pane.find('h1')
            collect(pane, 'other', label.get_text(' ', strip=True) if label else name.title())
    if not entries:
        raise ValueError('No public CABS event posts found')
    snapshot = {'checked': datetime.now(ZoneInfo('America/Los_Angeles')).date().isoformat(), 'posts': list(entries.values())}
    DATA.parent.mkdir(parents=True, exist_ok=True)
    DATA.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{len(entries)} distinct official event posts indexed')


def render_events():
    payload = json.loads(DATA.read_text(encoding='utf-8'))
    checked = date.fromisoformat(payload['checked']).strftime('%B %d, %Y')
    buckets = {key: [] for key in SECTIONS}
    seen = set()
    for post in payload['posts']:
        url = LINK.fullmatch(post['url'])
        if not url or url[1] in seen or post['section'] not in buckets or not post['title'].strip():
            raise ValueError('Invalid or duplicate CABS event entry')
        seen.add(url[1])
        category = escape(post['category'] or SECTIONS[post['section']])
        buckets[post['section']].append(f'''<article class="news-row">
  <p class="news-row-meta">{category}</p>
  <h3 class="news-row-body"><a href="{escape(post['url'])}">{escape(post['title'])}</a></h3>
</article>''')
    jump = ''.join(f'<a href="#{key}">{title}</a>' for key, title in SECTIONS.items())
    header = f'''<header class="news-heading">
  <p class="news-meta">Chinese American Biopharmaceutical Society</p>
  <h1>CABS events</h1>
  <p>{len(seen)} public posts from the <a href="{EVENTS}">official CABS Events &amp; News listing</a>. Snapshot checked {checked}; visit the original event page for current details and registration.</p>
  <nav class="news-jump" aria-label="On this page">{jump}<a href="../linkedin/">LinkedIn archive</a></nav>
</header>'''
    sections = []
    for key, title in SECTIONS.items():
        rows = '\n'.join(buckets[key]) or '<p>No posts listed in this section at the time of the snapshot.</p>'
        sections.append(f'<section class="news-archive" aria-labelledby="{key}"><h2 id="{key}">{title}</h2>\n{rows}\n</section>')
    return header + '\n' + '\n'.join(sections)


if __name__ == '__main__':
    try:
        refresh()
    except (ValueError, OSError) as exc:
        raise SystemExit(f'CABS event refresh failed: {exc}') from exc
