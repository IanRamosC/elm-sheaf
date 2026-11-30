// Starts Pagefind's search box in the page's #search element.
//
// `pagefind --site dist` writes the index and its UI to dist/pagefind/, next
// to this file. The page links this file by a path Sheaf rewrites, with the
// site's base path and a fingerprint, so this file's own address says where
// the site lives, and the index is found from it rather than from a path
// written in here.

const bundle = new URL("pagefind/", import.meta.url);

function load(element) {
  return new Promise((resolve, reject) => {
    element.addEventListener("load", resolve);
    element.addEventListener("error", () =>
      reject(new Error(`Couldn't load ${element.src ?? element.href}`)),
    );
    document.head.append(element);
  });
}

const stylesheet = document.createElement("link");
stylesheet.rel = "stylesheet";
stylesheet.href = new URL("pagefind-ui.css", bundle).href;

const script = document.createElement("script");
script.src = new URL("pagefind-ui.js", bundle).href;

await Promise.all([load(stylesheet), load(script)]);

const element = document.querySelector("#search");
// The message for readers without JavaScript, or without an index.
element.replaceChildren();
new window.PagefindUI({ element, bundlePath: bundle.pathname });
