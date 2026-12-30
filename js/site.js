{
  const S = window.SITE, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  if ($("people")) $("people").innerHTML = S.team.map(p => `<div><img src="img/${esc(p.photo)}" alt="Portrait of ${esc(p.name)}" loading="lazy"><h3>${esc(p.name)}</h3><p>${esc(p.role)}</p><p class="aff">${esc(p.place)}</p></div>`).join("");
  if ($("team")) $("team").innerHTML = S.team.map(p => `<article class="person"><img src="img/${esc(p.photo)}" alt="Portrait of ${esc(p.name)}"><div class="stackd" style="gap:14px"><div><h2 style="font-size:1.75rem">${esc(p.name)}</h2><p class="role" style="margin-top:8px">${esc(p.role)}</p><p class="src">${esc(p.place)}</p></div>${p.bio.map(b => `<p>${esc(b)}</p>`).join("")}${p.links.length ? `<div class="links">${p.links.map(([t, u]) => `<a href="${esc(u)}">${esc(t)}</a>`).join("")}</div>` : ""}</div></article>`).join("");
  if ($("partners")) $("partners").innerHTML = S.partners.length ? S.partners.map(p => `<div><h3>${esc(p.name)}</h3><p>${esc(p.role)}${p.letter ? ` <a href="${esc(p.letter)}">Read the letter</a>` : ""}</p></div>`).join("") : `<div><h3>Letters of support</h3><p>Partner organisations will be named here once their letters are signed.</p></div>`;
  if ($("mail") && S.email) $("mail").innerHTML = `<a class="btn" href="mailto:${esc(S.email)}">${esc(S.email)}</a>`;
}
