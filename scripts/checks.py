#!/usr/bin/env python3
"""Checks for sonnesystems.com. Run: python scripts/checks.py (exit code 0 means healthy)."""
import json
import re
import sys
from hashlib import sha256
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://sonnesystems.com"
SKIP = {".git", "node_modules", "__pycache__"}
TEXT = {".html", ".css", ".js", ".md", ".json", ".webmanifest", ".yml", ".py", ".txt", ".xml", ".svg"}
CANONICAL = {
    "/", "/product.html", "/lyfe/", "/aero/", "/lyfe/connect.html", "/aerodeck/", "/research.html",
    "/research/world-model/", "/research/eos-f1/", "/papers.html", "/devices/", "/about.html",
    "/lyfe/privacy.html",
}
RETIRED = re.compile(r"rexzen|altpsi|rex-wm|2πarc|2piarc|eternal|eos[- ]wm(?!\w*[-.]\d)", re.I)
SECRET = re.compile(r"sk-[A-Za-z0-9]{20,}|service_role|BEGIN (?:RSA |EC )?PRIVATE KEY|ghp_\w{20,}|AKIA[0-9A-Z]{16}")
PRIVATE = re.compile(r"\biisc\b|hiro lab|9aman\.aa@", re.I)
problems = []


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.ids, self.links, self.meta, self.canonical = set(), [], {}, None
        self.h1, self.inline, self.images, self.lang = 0, 0, [], None
        self.text, self.hidden = [], 0
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "html":
            self.lang = a.get("lang")
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href")
        if tag == "meta":
            self.meta[a.get("property") or a.get("name") or a.get("http-equiv")] = a.get("content", "")
        if tag == "h1":
            self.h1 += 1
        if tag == "img":
            self.images.append(a)
        if tag in ("script", "style"):
            self.hidden += 1
            if tag == "script" and not a.get("src") and a.get("type") != "application/ld+json":
                self.inline += 1
        for key in ("href", "src", "poster", "data-src"):
            if a.get(key):
                self.links.append(a[key])

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden -= 1

    def handle_data(self, data):
        if not self.hidden:
            self.text.append(data)


def files():
    for p in ROOT.rglob("*"):
        if p.is_file() and not SKIP & set(p.relative_to(ROOT).parts):
            yield p


def main():
    pages, stubs = {}, {}
    for p in files():
        rel = "/" + p.relative_to(ROOT).as_posix()
        if p.suffix.lower() not in TEXT or rel == "/scripts/checks.py":
            continue
        source = p.read_text(encoding="utf-8", errors="replace")
        for n, line in enumerate(source.splitlines(), 1):
            if ("\u2014" in line or "\u2013" in line) and "[\u2014\u2013]" not in line and not rel.startswith("/releases/"):
                problems.append(f"dash: {rel}:{n}")
        if SECRET.search(source):
            problems.append(f"secret: {rel}")
        if PRIVATE.search(source) and not rel.startswith("/releases/"):
            problems.append(f"private wording: {rel}")
        if p.suffix == ".html":
            url = rel[:-10] if rel.endswith("/index.html") else rel
            page = Page(source)
            page.source = source
            (stubs if page.meta.get("refresh") else pages)[url] = page

    everything = {**pages, **stubs}
    for url, page in everything.items():
        for link in page.links:
            u = urlsplit(urljoin(ORIGIN + url, unescape(link)))
            if u.scheme not in ("http", "https") or u.netloc != "sonnesystems.com":
                continue
            target = ROOT / u.path.lstrip("/")
            if u.path.endswith("/"):
                target /= "index.html"
            if not target.is_file():
                problems.append(f"link: {url} -> {link}")
            elif u.fragment and not u.fragment.startswith("/") and u.path in everything and u.fragment not in everything[u.path].ids | {
                    "explore", "following", "films", "saved", "profile"}:
                problems.append(f"anchor: {url} -> {link}")
            elif url in pages and u.path in stubs:
                problems.append(f"link goes through a redirect: {url} -> {link}")
    for url, page in stubs.items():
        target = page.meta["refresh"].split("url=")[-1]
        path = urlsplit(target).path
        if path in stubs or path not in pages:
            problems.append(f"redirect: {url} -> {target}")

    for url in sorted(CANONICAL):
        page = pages.get(url)
        if not page:
            problems.append(f"missing page: {url}")
            continue
        text = " ".join(page.text)
        if page.canonical != ORIGIN + url:
            problems.append(f"canonical: {url} says {page.canonical}")
        if not page.meta.get("description") or not page.lang or "viewport" not in page.meta:
            problems.append(f"metadata: {url}")
        if "Content-Security-Policy" not in page.meta or page.inline:
            problems.append(f"security policy or inline script: {url}")
        if RETIRED.search(text):
            problems.append(f"old name on {url}: {RETIRED.search(text).group(0)}")
        if any("alt" not in image for image in page.images):
            problems.append(f"image without alt: {url}")
        for payload in re.findall(r'<script type="application/ld\+json">(.*?)</script>', page.source, re.S):
            try:
                json.loads(payload)
            except ValueError as error:
                problems.append(f"structured data: {url} {error}")
    for url in set(pages) - CANONICAL:
        if "noindex" not in pages[url].meta.get("robots", "") and not url.startswith(("/tests/", "/lyfe/tests/")):
            problems.append(f"public page not in the page list: {url}")

    listed = {urlsplit(n.text).path for n in ET.parse(ROOT / "sitemap.xml").iter() if n.tag.endswith("}loc") and "image" not in n.tag}
    if listed != CANONICAL:
        problems.append(f"sitemap differs: {sorted(listed ^ CANONICAL)}")
    if (ROOT / "CNAME").read_text().strip() != "sonnesystems.com":
        problems.append("CNAME")
    for p in (ROOT / "papers").rglob("*") if (ROOT / "papers").is_dir() else []:
        if p.is_file() and p.suffix != ".html":
            problems.append(f"unexpected file in papers: {p.name}")

    for folder in sorted((ROOT / "releases").glob("eos-wm*")):
        archive = next(folder.glob("*.zip"))
        with ZipFile(archive) as z:
            if z.testzip():
                problems.append(f"release: damaged {archive.name}")
            top = z.namelist()[0].split("/")[0] + "/"
            for line in (folder / "SHA256SUMS.txt").read_text().splitlines():
                digest, name = line.split(maxsplit=1)
                name = re.sub(r"^\*?(?:\./)?", "", name)
                data = z.read(top + name) if top + name in z.namelist() else (
                    (folder / name).read_bytes() if (folder / name).is_file() else None)
                if data is None or sha256(data).hexdigest() != digest:
                    problems.append(f"release: checksum {archive.name} {name}")

    if problems:
        print(f"FAIL: {len(problems)} problem(s)")
        print("\n".join("  - " + x for x in problems))
        return 1
    print(f"OK: {len(pages)} pages, {len(stubs)} redirects, links, names, metadata and release checksums")
    return 0


if __name__ == "__main__":
    sys.exit(main())
