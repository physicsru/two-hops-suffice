# When Do Two Hops Suffice? Learning Reusable Composition in Looped Transformers

**Project page:** <https://physicsru.github.io/two-hops-suffice/>

**Authors:** Ru Wang, Gouki Minegishi, Yivan Zhang, Qi Cao, Yutaka Matsuo (*The University of Tokyo*)

Self-contained interactive project page (pure HTML + CSS + vanilla JS, no build step).

## Deploy to GitHub Pages (`https://physicsru.github.io/two-hops-suffice/`)

1. Create an empty **Public** repository on GitHub named **`two-hops-suffice`** under `physicsru` (<https://github.com/new>).
2. Push from this directory:
   ```bash
   cd project_page
   ./deploy_to_github.sh
   ```
3. In GitHub repository **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)` → **Save**

Within ~30–60 seconds the site will be live at **<https://physicsru.github.io/two-hops-suffice/>**.

## Update Paper / arXiv / Code Links

Edit `window.PAGE_LINKS` near the top of `index.html`:

```html
<script>
  window.PAGE_LINKS = {
    paper: "",   // e.g. "https://arxiv.org/pdf/XXXX.XXXXX"
    arxiv: "",   // e.g. "https://arxiv.org/abs/XXXX.XXXXX"
    code:  ""    // e.g. "https://github.com/physicsru/Composition_in_Transformer"
  };
</script>
```

## Local Preview

```bash
cd project_page
python3 -m http.server 8000
```
