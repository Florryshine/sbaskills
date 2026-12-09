import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('each animation engine has its own admin destination and independent page',()=>{
  const sidebar=read('../components/AdminSidebar.js');
  for (const [route,label] of [
    ['/admin/story-motion','Story Motion 2D'],
    ['/admin/stick-figure','Stick Figure 2D'],
    ['/admin/zach-3d','Zach-style 3D'],
  ]) {
    assert.ok(sidebar.includes(route), `missing navigation route ${route}`);
    assert.ok(sidebar.includes(label), `missing navigation label ${label}`);
    assert.ok(read(`../app${route}/page.js`).includes('export default function'));
  }
});

test('the legacy combined studio is not the destination for the three engines',()=>{
  const sidebar=read('../components/AdminSidebar.js');
  assert.ok(!sidebar.includes("href: '/admin/story-animation', label: 'Story Animation Studio'"));
});

test('legacy combined route redirects to Story Motion instead of showing shared tabs',()=>{
  const legacy=read('../app/admin/story-animation/page.js');
  assert.match(legacy,/redirect\('\/admin\/story-motion'\)/);
  assert.doesNotMatch(legacy,/Stick Figure 2D|Zach-style 3D/);
});
