const test = require('node:test');
const assert = require('node:assert/strict');

const { buildPeopleViews } = require('../assets/js/people-registry.js');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const readJSON = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const htmlFiles = dir => fs.readdirSync(path.join(root, dir))
  .filter(name => name.endsWith('.html') && name !== 'profile-template.html').sort();
const ids = rows => rows.map(p => p.id).sort();

test('buildPeopleViews derives every page roster from one registry', () => {
  const people = [
    { id: 'lead', name: 'Leader', type: 'leader', role: 'Program Lead', active: true },
    { id: 'mentor', name: 'Mentor', type: 'mentor', role: 'Mentor', active: true },
    { id: 'admin', name: 'Admin', type: 'admin', role: 'Admin & Mentor', active: true },
    { id: 'mentee-2026', name: 'Current Mentee', type: 'mentee', role: 'Intern', year: 2026 },
    { id: 'mentee-2025', name: 'Past Mentee', type: 'mentee', role: 'Intern', year: 2025 },
    { id: 'inactive-mentor', name: 'Inactive Mentor', type: 'mentor', role: 'Mentor', active: false }
  ];

  const views = buildPeopleViews(people, 2026);

  assert.deepEqual(views.homepage.leadership.map(p => p.id), ['lead']);
  assert.deepEqual(views.homepage.mentors.map(p => p.id), ['mentor', 'admin']);
  assert.deepEqual(views.homepage.mentees.map(p => p.id), ['mentee-2026']);
  assert.deepEqual(views.mentorPage.leadership.map(p => p.id), ['lead']);
  assert.deepEqual(views.mentorPage.admins.map(p => p.id), ['admin']);
  assert.deepEqual(views.mentorPage.mentors.map(p => p.id), ['mentor']);
  assert.deepEqual(Object.keys(views.cohorts), ['2025', '2026']);
  assert.deepEqual(views.cohorts[2025].map(p => p.id), ['mentee-2025']);
});

test('the production registry contains every roster and profile page', () => {
  const people = readJSON('people.json');
  const base = readJSON('assets/data/people-base.json');
  const byId = new Map(people.map(p => [p.id, p]));
  assert.equal(byId.size, people.length, 'Duplicate registry ID');
  assert.ok(people.every(p => p.id), 'Missing registry ID');
  for (const entry of base) {
    const record = byId.get(entry.id);
    assert.ok(record, 'Missing baseline record: ' + entry.id);
    assert.equal(record.type, entry.type, entry.id);
    assert.equal(record.active !== false, entry.active !== false, entry.id);
    if (entry.type === 'mentee') assert.equal(record.year, entry.year, entry.id);
  }
  const baseIds = new Set(ids(base));
  for (const p of people) {
    assert.ok(baseIds.has(p.id) || p.profile, 'Unmatched registry record: ' + p.id);
  }

  const year = 2026; // Explicit cohort under test, independent of its size.
  const views = buildPeopleViews(people, year);
  const active = people.filter(p => p.active !== false);
  const byType = type => active.filter(p => p.type === type);
  const leaders = byType('leader');
  const admins = byType('admin');
  const mentors = byType('mentor');
  const mentees = byType('mentee');
  assert.deepEqual(ids(views.homepage.leadership), ids(leaders));
  assert.deepEqual(ids(views.homepage.mentors), ids([...mentors, ...admins]));
  assert.deepEqual(ids(views.homepage.mentees), ids(mentees.filter(p => p.year === year)));
  assert.deepEqual(ids(views.mentorPage.leadership), ids(leaders));
  assert.deepEqual(ids(views.mentorPage.admins), ids(admins));
  assert.deepEqual(ids(views.mentorPage.mentors), ids(mentors));
  for (const name of ['Quinn Leng', 'Ying Yang', 'Alexander Wu']) {
    assert.ok(views.mentorPage.mentors.some(person => person.name === name), `${name} is not in the mentor-only section`);
    assert.ok(!views.mentorPage.admins.some(person => person.name === name), `${name} is still in the admin section`);
  }
  const years = [...new Set(mentees.map(p => String(p.year)))].sort();
  assert.deepEqual(Object.keys(views.cohorts).sort(), years);
  for (const key of years) {
    assert.deepEqual(ids(views.cohorts[key]), ids(mentees.filter(p => p.year === Number(key))), key);
  }

  const profileFiles = htmlFiles('people').map(name => 'people/' + name);
  const registeredProfiles = new Set(people.map(person => person.profile).filter(Boolean));
  assert.deepEqual([...registeredProfiles].sort(), profileFiles);

  const baixue = people.filter(person => person.name === 'Baixue Zhang (Doris)');
  assert.equal(baixue.length, 2);
  assert.ok(baixue.every(person => person.profile === 'people/baixue-zhang.html'));

  const permanent = [...new Map(people.filter(person => person.profile).map(person => [person.profile, person])).values()];
  for (const person of permanent) {
    assert.ok(person.year, `${person.name} is missing a program year`);
    assert.ok(person.affiliation, `${person.name} is missing an affiliation`);
    assert.ok(person.github || person.github_status, `${person.name} is missing GitHub information`);
    assert.ok(person.linkedin || person.linkedin_status, `${person.name} is missing LinkedIn information`);
  }

  const currentMentors = [...leaders, ...admins, ...mentors];
  for (const person of currentMentors) {
    assert.ok(person.affiliation, `${person.name} is missing a current professional affiliation`);
    assert.match(person.linkedin || '', /^https:\/\/(www\.)?linkedin\.com\/in\//, `${person.name} is missing a LinkedIn profile`);
    let affiliationSource;
    try {
      affiliationSource = new URL(person.affiliation_source);
    } catch {
      affiliationSource = null;
    }
    assert.ok(
      affiliationSource && affiliationSource.protocol === 'https:' && affiliationSource.hostname,
      `${person.name} affiliation lacks an HTTPS source`
    );
    const verified = person.affiliation_verified;
    assert.equal(typeof verified, 'string', `${person.name} affiliation lacks a verification date`);
    assert.match(verified, /^\d{4}-\d{2}-\d{2}$/, `${person.name} affiliation lacks a verification date`);
    const verifiedDate = new Date(`${verified}T00:00:00Z`);
    assert.ok(!Number.isNaN(verifiedDate.getTime()), `${person.name} affiliation verification date is not a real calendar date`);
    assert.equal(
      verifiedDate.toISOString().slice(0, 10),
      verified,
      `${person.name} affiliation verification date is not a real calendar date`
    );
    assert.ok(
      verified <= new Date().toISOString().slice(0, 10),
      `${person.name} affiliation verification date is in the future`
    );
  }
});

test('every page that renders cards loads the people registry helper before main.js', () => {
  const pages = fs.readdirSync(root, { recursive: true })
    .filter(name => name.endsWith('.html'))
    .map(name => path.join(root, name))
    .filter(file => fs.readFileSync(file, 'utf8').includes('main.js'));

  assert.ok(pages.length > 0);
  for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    const helper = html.indexOf('people-registry.js');
    const main = html.indexOf('main.js');
    assert.ok(helper >= 0, `${path.relative(root, file)} is missing people-registry.js`);
    assert.ok(helper < main, `${path.relative(root, file)} loads main.js before people-registry.js`);
  }
});

test('main.js loads people.json and builds page views from the registry', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'main.js'), 'utf8');

  assert.match(source, /new URL\("\.\.\/\.\.\/people\.json"/);
  assert.doesNotMatch(source, /data\/people\.json/);
  assert.match(source, /buildPeopleViews\(/);
  assert.match(source, /window\.DS4CABS_PEOPLE/);
  assert.doesNotMatch(source, /cohort\.mentors|cohort\.interns|cohort\.leadership|data\.team/);
});

test('generated people-data.js mirrors people.json for file previews', () => {
  const people = JSON.parse(fs.readFileSync(path.join(root, 'people.json'), 'utf8'));
  const script = fs.readFileSync(path.join(root, 'people-data.js'), 'utf8');
  const mirrored = JSON.parse(script.replace(/^window\.DS4CABS_PEOPLE = /, '').replace(/;\s*$/, ''));
  assert.deepEqual(mirrored, people);
  for (const page of ['index.html', 'mentor.html', 'cohort.html']) {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    assert.ok(html.indexOf('people-data.js') < html.indexOf('assets/js/main.js'), `${page} loads the file-preview registry too late`);
  }
});

test('projects.js contains cohort metadata but no duplicated person rosters', () => {
  const projectsPath = path.join(__dirname, '..', 'assets', 'js', 'projects.js');
  global.window = {};
  delete require.cache[require.resolve(projectsPath)];
  require(projectsPath);
  const projects = global.window.DS4CABS_PROJECTS;

  assert.equal(projects.team, undefined);
  for (const cohort of Object.values(projects.cohorts)) {
    assert.equal(cohort.mentors, undefined);
    assert.equal(cohort.interns, undefined);
    assert.equal(cohort.leadership, undefined);
  }
});

test('role README files are generated from people.json', () => {
  const { spawnSync } = require('node:child_process');
  const script = path.join(__dirname, '..', 'scripts', 'generate_people_readmes.py');
  const result = spawnSync('python3', [script, '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const readme = fs.readFileSync(path.join(__dirname, '..', 'people', 'README.md'), 'utf8');
  const dataRows = readme.split('\n').filter(line => /^\| [^|-]/.test(line) && !line.startsWith('| Person'));
  const links = dataRows.map(row => row.split('|').at(-2).trim()).sort();
  const expected = htmlFiles('people').map(name => '[View](https://ds4cabs.github.io/people/' + name + ')');
  assert.deepEqual(links, expected, 'Expected one directory link for each permanent page');
  assert.ok(dataRows.every(line => !line.includes('| — |')), 'people table contains a silent blank cell');
});

test('people folder provides the template and every permanent profile carries registration metadata', () => {
  const directory = 'people';
  assert.ok(fs.existsSync(path.join(root, directory, 'profile-template.html')), 'people template is missing');
  const profiles = htmlFiles(directory);
  assert.ok(profiles.length > 0, 'No permanent profiles found');
  for (const name of profiles) {
    const html = fs.readFileSync(path.join(root, directory, name), 'utf8');
    assert.match(html, /<meta name="ds4cabs-name" content="[^"]+"\s*\/?>/, `${directory}/${name} is missing ds4cabs-name`);
    assert.match(html, /<meta name="ds4cabs-role" content="[^"]+"\s*\/?>/, `${directory}/${name} is missing ds4cabs-role`);
    assert.match(html, /<meta name="ds4cabs-type" content="[^"]+"\s*\/?>/, `${directory}/${name} is missing ds4cabs-type`);
    if (/content="(?:mentee|applicant)"/.test(html)) {
      assert.match(html, /<meta name="ds4cabs-year" content="\d{4}"\s*\/?>/, `${directory}/${name} is missing ds4cabs-year`);
    }
  }

  const script = path.join(root, 'scripts', 'generate_people_readmes.py');
  const { spawnSync } = require('node:child_process');
  const result = spawnSync('python3', [script, '--validate'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('current-year role folders contain generated redirects to permanent people profiles', () => {
  const active = readJSON('people.json').filter(p => p.active !== false);
  const year = Math.max(...active.filter(p => p.type === 'mentee').map(p => p.year));
  assert.ok(Number.isInteger(year), 'Missing current mentee year');
  const groups = {
    mentor: p => p.type === 'mentor' || p.type === 'admin',
    admin: p => p.type === 'leader' || p.type === 'admin',
    mentee: p => p.type === 'mentee' && p.year === year
  };
  for (const [directory, belongs] of Object.entries(groups)) {
    const targets = new Set(active.filter(p => p.profile && belongs(p)).map(p => p.profile));
    const files = htmlFiles(directory);
    assert.deepEqual(files.map(name => 'people/' + name), [...targets].sort(), directory);
    for (const name of files) {
      const html = fs.readFileSync(path.join(root, directory, name), 'utf8');
      const target = html.match(/http-equiv="refresh" content="0; url=([^"]+)"/)?.[1];
      assert.equal(target, '../people/' + name, directory + '/' + name);
    }
  }
});

test('GitHub Actions validates profile uploads and regenerates the public registry', () => {
  const workflow = path.join(__dirname, '..', '.github', 'workflows', 'sync-people.yml');
  assert.ok(fs.existsSync(workflow), 'sync-people workflow is missing');
  const source = fs.readFileSync(workflow, 'utf8');
  assert.match(source, /pull_request:/);
  assert.match(source, /push:/);
  assert.match(source, /generate_people_readmes\.py --validate/);
  assert.match(source, /generate_people_readmes\.py/);
  assert.match(source, /git push/);
});

test('all three 2026 winter interns retain permanent profiles and appropriate shortcuts', () => {
  const people = readJSON('people.json');
  const cohort = buildPeopleViews(people, 2026).cohorts[2026];
  const activeMentees = people.filter(p => p.type === 'mentee' && p.active !== false);
  const currentYear = Math.max(...activeMentees.map(p => p.year));
  const currentProfiles = new Set(activeMentees
    .filter(p => p.year === currentYear && p.profile).map(p => p.profile));
  const expected = {
    'akshaya-marri': 'Akshaya Marri',
    'esi-twi-tawiah': 'Esi Twi Tawiah',
    'ziwei-he': 'Ziwei He'
  };
  for (const [slug, name] of Object.entries(expected)) {
    const profile = `people/${slug}.html`;
    assert.ok(fs.existsSync(path.join(root, profile)), `${name} is missing a permanent profile`);
    const person = cohort.find(record => record.profile === profile);
    assert.ok(person, `${name} is not listed in the 2026 cohort`);
    assert.equal(person.name, name);
    assert.equal(person.role, 'Winter Intern');
    assert.equal(person.email, undefined);
    const html = fs.readFileSync(path.join(root, profile), 'utf8');
    assert.match(html, /2026 Winter Intern/);
    assert.doesNotMatch(html, /mailto:|drive\.google\.com|ds4cabs-email/);
    const redirectPath = path.join(root, 'mentee', `${slug}.html`);
    if (currentProfiles.has(profile)) {
      const redirect = fs.readFileSync(redirectPath, 'utf8');
      assert.ok(redirect.includes(`url=../${profile}"`), `${name} shortcut points to the wrong profile`);
    } else {
      assert.ok(!fs.existsSync(redirectPath), `${name} has a stale historical shortcut`);
    }
  }
});
