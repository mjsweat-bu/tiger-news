import { test } from 'node:test';
import assert from 'node:assert/strict';
import { socialLinks, SUBREDDIT } from '../public/social.js';

for (const sport of ['football', 'basketball']) {
  test(`${sport}: every Social Media link opens r/wde on Reddit over https`, () => {
    const links = socialLinks(sport);
    assert.equal(links.length, 4);
    for (const l of links) {
      const u = new URL(l.url);
      assert.equal(u.protocol, 'https:');
      assert.equal(u.hostname, 'www.reddit.com');
      assert.ok(u.pathname.startsWith(`/r/${SUBREDDIT}/`), l.url);
      assert.ok(l.title && l.meta, 'has a label and a source line');
    }
  });

  test(`${sport}: searches stay inside r/wde and are about the right sport`, () => {
    const searches = socialLinks(sport).filter((l) => l.url.includes('/search/'));
    assert.equal(searches.length, 2);
    for (const l of searches) {
      const u = new URL(l.url);
      assert.equal(u.searchParams.get('restrict_sr'), '1');
      assert.equal(u.searchParams.get('sort'), 'new');
    }
    assert.equal(new URL(searches[0].url).searchParams.get('q'), sport);
  });
}

test('basketball game threads leave out football game threads', () => {
  const q = (sport) => new URL(socialLinks(sport).at(-1).url).searchParams.get('q');
  assert.equal(q('football'), '"game thread"');
  assert.equal(q('basketball'), '"game thread" basketball');
});
