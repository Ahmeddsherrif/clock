/** A small in-app confirm popup. confirmDialog({ title, body, ok }) resolves true (confirmed) or false (cancelled, Esc, backdrop). */
export function confirmDialog({ title = "Are you sure?", body = "", ok = "Continue", cancel = "Cancel", danger = true } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const wrap = document.createElement("div");
    wrap.className = "cfmLayer";
    wrap.innerHTML = '<div class="cfmScrim"></div><div class="cfmBox" role="alertdialog" aria-modal="true" aria-labelledby="cfmT" aria-describedby="cfmB">'
      + '<div class="cfmIcon" aria-hidden="true">!</div><h3 id="cfmT"></h3><p id="cfmB"></p>'
      + '<div class="cfmBtns"><button type="button" class="btn cfmNo">Cancel</button><button type="button" class="btn cfmYes"></button></div></div>';
    wrap.querySelector("h3").textContent = title;
    wrap.querySelector("p").textContent = body;
    const yes = wrap.querySelector(".cfmYes"), no = wrap.querySelector(".cfmNo");
    yes.textContent = ok; no.textContent = cancel; yes.classList.toggle("danger", danger);
    const done = (v) => { document.removeEventListener("keydown", onKey, true); wrap.remove(); if (prev && prev.focus) prev.focus(); resolve(v); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === "Tab") { e.preventDefault(); (document.activeElement === yes ? no : yes).focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    yes.addEventListener("click", () => done(true));
    no.addEventListener("click", () => done(false));
    wrap.querySelector(".cfmScrim").addEventListener("click", () => done(false));
    document.body.appendChild(wrap);
    yes.focus();
  });
}
