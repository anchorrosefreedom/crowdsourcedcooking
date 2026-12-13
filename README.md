# CrowdSourced Cooking

Static site on Firebase Hosting with Firestore + Firebase Auth (crowdsourcedcooking.com).

## Layout
- `assets/js/firebase.js`: the one Firebase config + SDK exports. Every page imports from it.
- `assets/js/utils.js`: recipe helpers (ingredients/steps as string or array, tag normalisation, times, paste-box parser).
- `assets/js/layout.js`: shared header/nav and footer (`<div id="site-header">` / `<div id="site-footer">`).
- `assets/css/site.css`: the one stylesheet.
- Pages: `index.html` (home), `categories.html` (browse + search), `recipe.html?id=…`, `submit-recipe.html` (add / edit / MiMO),
  `login.html`, `logout.html`, `my-cookbook.html`, `blog.html`, `new-blog-post.html`, `about.html`, `privacy.html`, `404.html`,
  plus the diet guides (`keto.html`, `carb-guide.html`, `keto-calculator.html`) and `eguide-nothing-to-starter.html`.

## Run locally
```
npx serve -l 8080 .
```
Then open http://localhost:8080. Pages read the live Firestore database (public reads).

## Publish
```
firebase login
firebase deploy --only hosting            # the website
firebase deploy --only firestore:rules    # after reviewing firestore.rules
```
