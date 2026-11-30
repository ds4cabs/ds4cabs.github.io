const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const load = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('LinkedIn archive indexes each saved public post once, newest first', () => {
  assert.match(load('index.html'), /href="linkedin\/">CABS LinkedIn archive/);
  const html = load('linkedin/index.html');
  const entries = JSON.parse(load('linkedin/posts.json'));
  const links = [...html.matchAll(/<a href="(https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:activity:\d+)"/g)].map(m => m[1]);
  assert.ok(entries.length > 0);
  assert.deepEqual(links, entries.map(p => p.url));
  assert.equal(new Set(links).size, links.length);
  const dates = [...html.matchAll(/<time datetime="([\d-]+)"/g)].map(m => m[1]);
  assert.deepEqual(dates, entries.map(p => p.date));
  assert.deepEqual(dates, [...dates].sort().reverse());
  for (const entry of entries) assert.deepEqual(Object.keys(entry).sort(), ['date', 'title', 'url']);
  assert.match(html, /href="https:\/\/www\.linkedin\.com\/company\/cabsweb\/"/);
  assert.match(html, /not a live feed/i);
  assert.doesNotMatch(html, /\/admin\/page-posts\/|mailto:/);
});

test('CABS event index lists every distinct public event post in its source section', () => {
  assert.ok(load('index.html').includes('href="events/">CABS events'));
  const page = load('events/index.html');
  const { posts: entries } = JSON.parse(load('events/posts.json'));
  const links = [...page.matchAll(/<a href="(https:\/\/www\.cabsweb\.org\/events\/\d+\/[^"<>]+)"/g)].map(m => m[1]);
  assert.deepEqual(links, entries.map(p => p.url));
  assert.equal(new Set(links.map(u => new URL(u).pathname.split('/')[2])).size, entries.length);
  for (const [section, title] of [['upcoming', 'Upcoming events'], ['recent', 'Recent events'], ['other', 'More event posts']]) {
    const group = page.match(new RegExp(`<section[^>]*aria-labelledby="${section}"[\\s\\S]*?<\\/section>`))?.[0];
    assert.ok(group?.includes(title));
    const urls = [...group.matchAll(/<a href="(https:\/\/www\.cabsweb\.org\/events\/\d+\/[^"<>]+)"/g)].map(m => m[1]);
    assert.deepEqual(urls, entries.filter(p => p.section === section).map(p => p.url));
  }
});

test('homepage footer groups links into short lists and includes both CABS indexes', () => {
  const footer = load('index.html').match(/<footer\b[\s\S]*?<\/footer>/)?.[0];
  assert.ok(footer);
  const groups = [...footer.matchAll(/<nav\b[\s\S]*?<\/nav>/g)].map(m => m[0]);
  assert.equal(groups.length, 5);
  for (const group of groups) assert.ok((group.match(/<a href=/g) || []).length <= 3);
  assert.ok(footer.includes('href="events/"') && footer.includes('href="linkedin/"'));
  assert.equal((footer.match(/>Mentors<\/a>/g) || []).length, 1);
});

test('News replaces Featured in the primary navigation without removing Featured Projects', () => {
  const home = load('index.html');
  for (const page of ['index.html', 'mentor.html', 'cohort.html', 'trending.html']) {
    const nav = load(page).match(/<nav\b[^>]*id="navMenu"[^>]*>[\s\S]*?<\/nav>/)[0];
    assert.match(nav, /<a href="news\/">News<\/a>/);
    assert.doesNotMatch(nav, />Featured<\/a>/);
  }
  assert.match(home, /id="featured"/);
});

test('published stories have crawlable pages and are reused in the homepage and archive', () => {
  const result = spawnSync('python3', ['scripts/generate_news.py', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  const home = load('index.html').split('<!-- NEWS:START -->')[1].split('<!-- NEWS:END -->')[0];
  const archive = load('news/index.html');
  assert.match(archive, /CABS IT &amp; Data Science Committee/);
  assert.match(archive, /Programs &amp; initiatives/);
  assert.match(archive, /Featured news/);
  const timeline = archive.match(/<section id="timeline"[\s\S]*?<\/section>/)?.[0];
  assert.ok(timeline, 'Chronological timeline is missing');
  assert.doesNotMatch(timeline, /class="news-card/);
  const entries = [...timeline.matchAll(/<article class="news-row">[\s\S]*?<\/article>/g)];
  assert.ok(entries.length > 0);
  for (const [row] of entries) {
    assert.match(row, /<time datetime="\d{4}-\d{2}-\d{2}">/);
    const summary = row.match(/<p class="news-summary">([^<]+)<\/p>/)?.[1];
    assert.ok(summary && summary.length <= 125, 'Each timeline summary must be brief');
  }
  const posts = [...timeline.matchAll(/href="(\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\/"/g)].map((m) => m[1]);
  const sources = fs.readdirSync(path.join(root, 'news/posts')).filter(p => p.endsWith('.md')).map(p => p.slice(0, -3));
  assert.deepEqual([...posts].sort(), sources.sort());
  assert.doesNotMatch(archive, /mail\.google\.com|Goodstack|Life Sciences Verification Program/);
  assert.deepEqual(posts.map((p) => p.slice(0, 10)), posts.map((p) => p.slice(0, 10)).sort().reverse());
  assert.deepEqual([...home.matchAll(/href="news\/(\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\/"/g)].map((m) => m[1]), posts.slice(0, 3));
  for (const slug of posts) {
    const article = load(`news/${slug}/index.html`);
    assert.match(article, /<article\b/);
    assert.doesNotMatch(article, /mail\.google\.com|Goodstack|Life Sciences Verification Program/);
    assert.ok(article.includes(`https://ds4cabs.github.io/news/${slug}/`));
    assert.match(article, /href="\.\.\/">All news<\/a>/);
  }
});

test('historical internship milestones are standalone entries in the News timeline', () => {
  const archive = load('news/index.html');
  const timeline = archive.match(/<section id="timeline"[\s\S]*?<\/section>/)?.[0];
  assert.ok(timeline);
  const milestones = [
    '2026-06-21-summer-internship-kickoff',
    '2025-08-02-summer-internship-final-presentations',
    '2025-05-31-summer-internship-kickoff',
    '2024-04-01-first-summer-internship-announced',
  ];
  const positions = milestones.map(slug => timeline.indexOf(`href="${slug}/"`));
  assert.ok(positions.every(p => p >= 0), 'Missing historical milestone in the News listing');
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test('LinkedIn announcements appear in the timeline and keep their source links', () => {
  const timeline = load('news/index.html').match(/<section id="timeline"[\s\S]*?<\/section>/)?.[0];
  assert.ok(timeline);
  for (const [slug, activity] of [
    ['2026-05-31-ds4cabs-internship-website-launch', '7466894008016072704'],
    ['2026-06-08-summer-internship-cohort-announced', '7469765218932441088'],
    ['2026-08-03-summer-internship-peer-learning', '7490076855874789376'],
  ]) {
    assert.ok(timeline.includes(`href="${slug}/"`), `Missing LinkedIn story: ${slug}`);
    assert.ok(load(`news/${slug}/index.html`).includes(`linkedin.com/feed/update/urn:li:activity:${activity}`));
  }
});

test('News timeline links directly to the matching LinkedIn post when available', () => {
  const archive = load('news/index.html');
  const timeline = archive.match(/<section id="timeline"[\s\S]*?<\/section>/)?.[0];
  assert.ok(timeline);
  for (const [row] of timeline.matchAll(/<article class="news-row">[\s\S]*?<\/article>/g)) {
    const slug = row.match(/<h3><a href="([a-z0-9-]+)\/"/)?.[1];
    assert.ok(slug);
    const article = load(`news/${slug}/index.html`);
    const link = article.match(/href="(https:\/\/www\.linkedin\.com\/(?:feed\/update\/urn:li:activity:|posts\/cabsweb_|events\/)[^"<>]+)"/)?.[1];
    const shortcut = row.match(/class="news-row-link" href="([^"]+)"/)?.[1];
    if (link) {
      assert.equal(shortcut, link, `LinkedIn shortcut should match the article's source: ${slug}`);
      assert.match(row, />LinkedIn ↗<\/a>/);
    } else {
      assert.equal(shortcut, undefined, `Do not label a fallback LinkedIn: ${slug}`);
    }
  }
  assert.match(archive, /href="https:\/\/www\.linkedin\.com\/company\/cabsweb\/"/);
});

test('entries without LinkedIn show a curated public resource from the article', () => {
  const timeline = load('news/index.html').match(/<section id="timeline"[\s\S]*?<\/section>/)?.[0];
  assert.ok(timeline);
  for (const [row] of timeline.matchAll(/<article class="news-row">[\s\S]*?<\/article>/g)) {
    if (row.includes('>LinkedIn ↗</a>')) continue;
    const slug = row.match(/<h3><a href="([a-z0-9-]+)\/"/)?.[1];
    const article = load(`news/${slug}/index.html`);
    const fallback = row.match(/class="news-row-link news-row-resource" href="(https:\/\/[^"<>]+)"[^>]*>More info ↗<\/a>/)?.[1];
    assert.ok(fallback, `Missing public resource: ${slug}`);
    assert.ok(article.includes(`href="${fallback}"`), `Resource not in article: ${slug}`);
    assert.match(new URL(fallback).hostname, /^(?:www\.cabsweb\.org|www\.biopacificconference\.org|ds4cabs\.github\.io|github\.com)$/);
  }
});

test('winter internship story introduces each confirmed pair using public profiles', () => {
  const article = load('news/2026-11-29-winter-internship/index.html');
  const pairs = [
    ['akshaya-marri', 'yuntao-zhang'],
    ['esi-twi-tawiah', 'rakesh-pai'],
    ['ziwei-he', 'yongli-shan'],
  ];
  const paragraphs = [...article.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => m[1]);
  for (const [intern, mentor] of pairs) {
    const urls = [intern, mentor].map(slug => `https://ds4cabs.github.io/people/${slug}.html`);
    assert.ok(paragraphs.some(row => urls.every(url => row.includes(url))), `Missing pair: ${intern} and ${mentor}`);
  }
  assert.match(article, /one-page flyer or poster/);
  assert.doesNotMatch(article, /mailto:|linear\.app|drive\.google\.com/);
});

test('winter internship story introduces the five program team members', () => {
  const article = load('news/2026-11-29-winter-internship/index.html');
  const team = article.match(/<h2>Program team<\/h2>\s*<ul>([\s\S]*?)<\/ul>/)?.[1];
  assert.ok(team, 'Missing program team biographies');
  const entries = [...team.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => m[1]);
  assert.equal(entries.length, 5);
  for (const name of ['Lena', 'Doris', 'Zhiqing Wang', 'Zuolin Cheng', 'Jingrui Mu']) {
    assert.ok(entries.some(row => row.includes(name) && /href="https:\/\//.test(row)), `Missing linked bio: ${name}`);
  }
});

test('winter internship story links the previous summer cohorts in newest-first order', () => {
  const article = load('news/2026-11-29-winter-internship/index.html');
  const history = article.match(/<h2>Program history<\/h2>([\s\S]*?)<h2>/)?.[1];
  assert.ok(history, 'Missing program history');
  const cohortYears = [...history.matchAll(/<h3>Summer (\d{4})<\/h3>/g)].map(m => m[1]);
  assert.deepEqual(cohortYears, ['2026', '2025', '2024']);
  assert.match(history, /August 29–30/);
  for (const year of cohortYears) assert.ok(history.includes(`cohort.html?year=${year}`));
});

test('winter internship story links to public program and practical resources', () => {
  const article = load('news/2026-11-29-winter-internship/index.html');
  assert.match(article, /<h2>Public resources<\/h2>/);
  for (const url of [
    'https://ds4cabs.github.io/#projects',
    'https://github.com/ds4cabs/CABS-Data-Science-Summer-Internship-Program',
    'https://docs.github.com/en/account-and-profile/how-tos/profile-customization/managing-your-profile-readme',
    'https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request',
    'https://mermaid.js.org/syntax/flowchart.html',
  ]) assert.ok(article.includes(`href="${url}"`), `Missing link: ${url}`);
});
