// Shared header + footer for every page. Put <div id="site-header"></div> and
// <div id="site-footer"></div> in a page and load this file as a module.
import { auth, onAuthStateChanged } from './firebase.js';

const LINKS = [
  ['categories.html', 'Recipes', 'recipes'],
  ['submit-recipe.html', 'Add a Recipe', 'add'],
  ['my-cookbook.html', 'My Cookbook', 'cookbook'],
  ['keto.html', 'Diets', 'diets'],
];
const current = document.body.dataset.page || '';

function header() {
  const links = LINKS.map(([href, label, key]) =>
    '<a href="' + href + '"' + (key === current ? ' class="active" aria-current="page"' : '') + '>' + label + '</a>').join('');
  return '<div class="cc-header"><div class="cc-header-inner">' +
    '<a class="cc-brand" href="index.html"><img src="2026-03-31-14-48-30-crowdsourced-cooking-logo.png" alt="" width="40" height="40"><span>CrowdSourced Cooking</span></a>' +
    '<button class="cc-menu-btn" aria-label="Menu" aria-expanded="false">☰</button>' +
    '<div class="cc-links" role="navigation" aria-label="Main">' + links +
    '<a href="login.html" class="cc-auth' + (current === 'login' ? ' active' : '') + '" id="cc-auth">Log in</a></div>' +
    '</div></div>';
}
function footer() {
  return '<div class="cc-footer"><div class="cc-footer-inner">' +
    '<span>© ' + new Date().getFullYear() + ' CrowdSourced Cooking · made by cooks, for cooks</span>' +
    '<span class="cc-footer-links"><a href="about.html">About</a><a href="keto.html">Diet guides</a><a href="keto-calculator.html">Keto calculator</a><a href="carb-guide.html">Carb guide</a><a href="blog.html">Blog</a><a href="privacy.html">Privacy</a></span>' +
    '</div></div>';
}

const h = document.getElementById('site-header');
if (h) h.outerHTML = header();
const f = document.getElementById('site-footer');
if (f) f.outerHTML = footer();

const btn = document.querySelector('.cc-menu-btn');
btn?.addEventListener('click', () => {
  const open = document.querySelector('.cc-links').classList.toggle('open');
  btn.setAttribute('aria-expanded', String(open));
});

onAuthStateChanged(auth, user => {
  const a = document.getElementById('cc-auth');
  if (!a) return;
  if (user) {
    a.textContent = 'Log out';
    a.href = 'logout.html';
    a.title = 'Signed in as ' + (user.displayName || user.email || '');
    a.classList.remove('active');
  } else {
    a.textContent = 'Log in';
    a.href = 'login.html?redirect=' + encodeURIComponent(location.pathname.split('/').pop() + location.search);
  }
});
