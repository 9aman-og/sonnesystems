(() => {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const compactHeader = window.matchMedia("(max-width: 790px)");
  const menuButton = document.querySelector(".studio-menu-button");
  const nav = document.getElementById("studio-nav");

  if (menuButton && nav) {
    function setMenu(open) {
      menuButton.hidden = !compactHeader.matches;
      menuButton.setAttribute("aria-expanded", String(open));
      nav.hidden = compactHeader.matches && !open;
    }

    document.body.classList.add("studio-menu-ready");
    setMenu(false);
    compactHeader.addEventListener("change", () => {
      const active = document.activeElement;
      setMenu(false);
      if (compactHeader.matches && nav.contains(active)) menuButton.focus();
      if (!compactHeader.matches && active === menuButton) nav.querySelector("a").focus();
    });
    menuButton.addEventListener("click", () => setMenu(nav.hidden));
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && compactHeader.matches && !nav.hidden) {
        setMenu(false);
        menuButton.focus();
      }
    });
  }

  for (const component of document.querySelectorAll("[data-studio-tabs]")) {
    const list = component.querySelector("[data-tab-list]");
    if (!list) continue;
    const vertical = list.getAttribute("aria-orientation") === "vertical";
    const tabs = Array.from(list.querySelectorAll("[data-tab]"));
    const panels = tabs.map(tab => document.getElementById(tab.hash.slice(1)));
    if (!tabs.length || panels.some(panel => !panel)) continue;

    function select(index, focus = false) {
      tabs.forEach((tab, position) => {
        const selected = position === index;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[position].hidden = !selected;
      });
      if (focus) tabs[index].focus();
    }

    list.setAttribute("role", "tablist");
    tabs.forEach((tab, index) => {
      const panel = panels[index];
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panel.id);
      panel.setAttribute("role", "tabpanel");
      panel.tabIndex = 0;
      tab.addEventListener("click", event => {
        event.preventDefault();
        select(index);
      });
      tab.addEventListener("keydown", event => {
        let next;
        switch (event.key) {
          case vertical ? "ArrowUp" : "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
          case vertical ? "ArrowDown" : "ArrowRight": next = (index + 1) % tabs.length; break;
          case "Home": next = 0; break;
          case "End": next = tabs.length - 1; break;
          default: return;
        }
        event.preventDefault();
        select(next, true);
      });
    });

    function selectHash() {
      const index = tabs.findIndex(tab => tab.hash === window.location.hash);
      if (index >= 0) select(index);
    }

    component.classList.add("studio-tabs-ready");
    select(0);
    selectHash();
    window.addEventListener("hashchange", selectHash);
  }

  if (!reducedMotion.matches && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.remove("studio-awaiting");
        observer.unobserve(entry.target);
      }
    });
    document.body.classList.add("studio-enter-ready");
    for (const item of document.querySelectorAll("[data-enter]")) {
      if (item.getBoundingClientRect().top <= window.innerHeight) continue;
      item.classList.add("studio-awaiting");
      observer.observe(item);
    }
  }

  const film = document.querySelector("[data-film-dialog]");
  if (!film || typeof film.showModal !== "function") return;
  const video = film.querySelector("video");
  const heading = film.querySelector("[data-film-heading]");
  const caption = film.querySelector("[data-film-caption]");
  let returnFocus = null;

  for (const link of document.querySelectorAll("[data-film]")) {
    link.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      returnFocus = link;
      heading.textContent = link.dataset.filmTitle;
      caption.textContent = link.dataset.filmDescription;
      video.poster = link.dataset.filmPoster;
      video.src = link.href;
      film.showModal();
      if (!reducedMotion.matches) video.play().catch(() => {});
    });
  }

  film.addEventListener("click", event => {
    if (event.target !== film) return;
    const bounds = film.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) film.close();
  });
  film.addEventListener("close", () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    returnFocus?.focus();
  });
  window.addEventListener("pagehide", () => video.pause());
})();
