import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const { getInternshipCover, INTERNSHIP_COVERS } = await import(
  '../src/components/careers/internshipCovers.ts'
);
const root = new URL('../public/', import.meta.url);
const jsonInternships = JSON.parse(
  readFileSync(new URL('courses-json/internships.json', root), 'utf8'),
);
const careersSource = readFileSync(
  new URL('../src/services/careersService.ts', import.meta.url),
  'utf8',
);
const cardSource = readFileSync(
  new URL('../src/components/careers/InternshipCard.tsx', import.meta.url),
  'utf8',
);

test('every known internship has its own specific cover; none is shared', () => {
  const keys = Object.keys(INTERNSHIP_COVERS);
  assert.equal(keys.length, 14);
  const covers = keys.map((slug) => getInternshipCover({ slug }));
  assert.equal(new Set(covers).size, covers.length);
  for (const cover of covers) {
    assert.ok(cover.startsWith('/assets/internship-covers/'), cover);
    assert.ok(existsSync(new URL(`.${cover}`, root)), `${cover} is missing`);
    const svg = readFileSync(new URL(`.${cover}`, root), 'utf8');
    assert.ok(svg.includes('KaizenQ'), `${cover} has no KaizenQ branding`);
    assert.ok(svg.includes('INTERNSHIP'), `${cover} is not labelled internship`);
  }
});

test('catalogue data agrees with the curated cover', () => {
  for (const item of jsonInternships) {
    assert.equal(item.thumbnail, INTERNSHIP_COVERS[item.id], item.id);
    assert.equal(getInternshipCover(item), item.thumbnail, item.id);
  }
  for (const [slug, cover] of Object.entries(INTERNSHIP_COVERS)) {
    if (slug.startsWith('intern-')) continue;
    assert.ok(
      careersSource.includes(`slug: '${slug}',\n    thumbnail: '${cover}'`),
      `${slug} default opening thumbnail mismatch`,
    );
  }
});

test('generic stock photos are gone from internship cards', () => {
  assert.ok(!cardSource.includes('images.unsplash.com'));
  assert.ok(cardSource.includes('getInternshipCover'));
  // A stock photo stored on a role never beats its curated cover.
  assert.equal(
    getInternshipCover({
      slug: 'ui-ux-design-product-internship',
      thumbnail:
        'https://images.unsplash.com/photo-1522071820081-009f0129c71c',
    }),
    INTERNSHIP_COVERS['ui-ux-design-product-internship'],
  );
});

test('admin-created internships get a domain-specific cover, not the AI photo', () => {
  assert.equal(
    getInternshipCover({ title: 'UI/UX Design Intern', domain: 'Design' }),
    '/assets/internship-covers/domain-design.svg',
  );
  assert.equal(
    getInternshipCover({ title: 'QA Testing Intern', domain: 'Quality' }),
    '/assets/internship-covers/domain-qa.svg',
  );
  assert.equal(
    getInternshipCover({
      title: 'Full Stack Intern',
      requiredSkills: 'React, Node.js',
    }),
    '/assets/internship-covers/domain-fullstack.svg',
  );
  assert.equal(
    getInternshipCover({ title: 'Data Science Intern', domain: 'Data' }),
    '/assets/internship-covers/domain-data.svg',
  );
  // "ai" inside another word must not trigger the AI cover.
  assert.equal(
    getInternshipCover({ title: 'Available Domain Intern', domain: 'Operations' }),
    '/assets/internship-covers/domain-generic.svg',
  );
  for (const name of [
    'domain-design', 'domain-qa', 'domain-fullstack', 'domain-data', 'domain-generic',
  ]) {
    assert.ok(
      existsSync(new URL(`assets/internship-covers/${name}.svg`, root)),
      `${name}.svg is missing`,
    );
  }
});

test('an uploaded cover wins over the curated cover', () => {
  const uploaded = 'https://firebasestorage.googleapis.com/v0/b/x/o/cover.webp';
  assert.equal(
    getInternshipCover({ slug: 'ai-ml-engineering-internship', thumbnail: uploaded }),
    uploaded,
  );
});
