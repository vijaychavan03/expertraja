/* ============================================================
   expertRaja — production app logic (plain JS, no build step)
   Works in two modes:
   • LIVE  — config.js holds real Supabase URL + anon key:
             accounts, profiles and enquiries use Supabase.
   • DEMO  — config.js still has placeholders: everything is
             stored in the visitor's own browser (localStorage)
             so the site can be fully tried before going live.
   ============================================================ */
"use strict";

/* ---------- safe storage (never crash on blocked storage) ---------- */
const memStore = {};
function storeGet(k) {
  try { const v = localStorage.getItem(k); return v === null ? (memStore[k] ?? null) : v; }
  catch (e) { return memStore[k] ?? null; }
}
function storeSet(k, v) {
  memStore[k] = v;
  try { localStorage.setItem(k, v); } catch (e) { /* in-memory fallback already set */ }
}
function storeRemove(k) {
  delete memStore[k];
  try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
}
function readJSON(key, fallback) {
  try { const raw = storeGet(key); return raw ? JSON.parse(raw) : fallback; }
  catch (e) { return fallback; }
}
function writeJSON(key, value) { storeSet(key, JSON.stringify(value)); }

/* ---------- config / mode ---------- */
const cfg = window.EXPERTRAJA_CONFIG || {};
const LIVE = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
  cfg.SUPABASE_URL !== "YOUR_SUPABASE_URL" && cfg.SUPABASE_ANON_KEY !== "YOUR_SUPABASE_ANON_KEY" &&
  typeof window.supabase !== "undefined";
let sb = null;
if (LIVE) { sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); }

/* ---------- data ---------- */
const CATEGORIES = window.EXPERTRAJA_SERVICES || [];
const LOCATIONS = window.EXPERTRAJA_LOCATIONS || {};
const PASTELS = ["pastel-0", "pastel-1", "pastel-2", "pastel-3", "pastel-4", "pastel-5", "pastel-6", "pastel-7"];
const AVATARS = ["", "c1", "c2", "c3", "c4", "c5"];

/* ---------- state ---------- */
let currentUser = null;              // { id, email } or null
let loc = readJSON("er_location", { state: "", city: "" });
let selectedCategory = null;         // category name or null
let selectedService = null;          // service name or null
let searchText = "";
let editingProfileId = null;
let enquiryTarget = null;            // profile the enquiry modal is for
let bannerStarted = false;           // true once the top slider has started (admin slides must land before this)
let reviewTarget = null;             // profile the review modal is for
let reviewRating = 0;                // stars picked in the review modal
let reviewSummary = {};              // profileId -> { avg, count } from APPROVED reviews only
let pendingPhotoFile = null;         // new profile photo picked in the form, uploaded on Save
let pendingBannerFile = null;        // new banner photo picked in the form, uploaded on Save
let photoRemoved = false;            // expert tapped Remove on the existing profile photo
let bannerRemoved = false;           // expert tapped Remove on the existing banner

/* ---------- small helpers ---------- */
const $ = (id) => document.getElementById(id);
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}
function avatarClass(id) {
  let h = 0; const s = String(id || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
  return AVATARS[h % AVATARS.length];
}
function starRow(rating) {
  const full = Math.round(parseFloat(rating));
  return "★★★★★".slice(0, full) + "☆☆☆☆☆".slice(0, 5 - full);
}
function waNumber(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return d;
}
function newId() { return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9); }

/* ============================================================
   Profile photos — picked in the profile form, compressed in
   the browser (like WhatsApp does) so uploads stay small, then
   stored in the Supabase Storage bucket "expert-photos" under
   the expert's own folder. In demo mode a small data URL is
   kept in the browser instead.
   ============================================================ */
function compressImage(file, maxW, maxH) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      // Center-crop to the target shape, then scale down to maxW x maxH
      const targetRatio = maxW / maxH;
      let sw = img.naturalWidth, sh = img.naturalHeight;
      let sx = 0, sy = 0;
      if (sw / sh > targetRatio) { const w = sh * targetRatio; sx = (sw - w) / 2; sw = w; }
      else { const h = sw / targetRatio; sy = (sh - h) / 2; sh = h; }
      const scale = Math.min(1, maxW / sw, maxH / sh);
      const cw = Math.max(1, Math.round(sw * scale)), ch = Math.max(1, Math.round(sh * scale));
      const canvas = document.createElement("canvas");
      canvas.width = cw; canvas.height = ch;
      canvas.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
      canvas.toBlob((b) => { if (b) resolve(b); else reject(new Error("Photo could not be processed. Please try another photo.")); }, "image/jpeg", 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That photo could not be read. Please try another one.")); };
    img.src = url;
  });
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Photo could not be read."));
    r.readAsDataURL(blob);
  });
}
async function prepareProfileImage(kind, file) {
  // kind "photo" = square profile picture, "banner" = wide cover photo.
  // Returns the value to save in photo_url / banner_url.
  const blob = kind === "photo" ? await compressImage(file, 512, 512) : await compressImage(file, 1280, 720);
  if (!LIVE) return await blobToDataUrl(blob);
  const path = currentUser.id + "/" + kind + "-" + Date.now() + ".jpg";
  const { error } = await sb.storage.from("expert-photos").upload(path, blob, { contentType: "image/jpeg", upsert: true });
  if (error) throw error;
  return sb.storage.from("expert-photos").getPublicUrl(path).data.publicUrl;
}
function setPhotoPreview(kind, url) {
  const img = $("f" + kind + "Preview"), empty = $("f" + kind + "Empty"), rm = $("f" + kind + "Remove");
  if (url) { img.src = url; img.hidden = false; empty.hidden = true; rm.hidden = false; }
  else { img.hidden = true; img.removeAttribute("src"); empty.hidden = false; rm.hidden = true; }
}

/* ============================================================
   Banner slider — auto-rotating, no header above it
   ============================================================ */
function initBanner() {
  bannerStarted = true;
  const track = $("bannerTrack");
  const dotsWrap = $("bannerDots");
  const count = track.children.length;
  let idx = 0, timer = null;
  for (let i = 0; i < count; i++) {
    const b = document.createElement("button");
    b.setAttribute("aria-label", "Banner " + (i + 1));
    b.addEventListener("click", () => { go(i); restart(); });
    dotsWrap.appendChild(b);
  }
  const dots = dotsWrap.children;
  function go(i) {
    idx = (i + count) % count;
    track.style.transform = "translateX(-" + idx * 100 + "%)";
    for (let j = 0; j < count; j++) dots[j].classList.toggle("active", j === idx);
  }
  function restart() { clearInterval(timer); timer = setInterval(() => go(idx + 1), 4000); }
  go(0); restart();
}

/* ============================================================
   Location picker — State → City
   ============================================================ */
function fillStates(selectEl, selected) {
  selectEl.innerHTML = '<option value="">All India</option>' +
    Object.keys(LOCATIONS).map((s) => `<option ${s === selected ? "selected" : ""}>${esc(s)}</option>`).join("");
}
function fillCities(selectEl, state, selected, allLabel) {
  const cities = state && LOCATIONS[state] ? LOCATIONS[state] : [];
  selectEl.innerHTML = `<option value="">${allLabel}</option>` +
    cities.map((c) => `<option ${c === selected ? "selected" : ""}>${esc(c)}</option>`).join("");
}
function initLocation() {
  const st = $("stateSelect"), ct = $("citySelect");
  fillStates(st, loc.state);
  fillCities(ct, loc.state, loc.city, "All Cities");
  st.addEventListener("change", () => {
    loc = { state: st.value, city: "" };
    fillCities(ct, loc.state, "", "All Cities");
    writeJSON("er_location", loc);
    refreshExperts();
  });
  ct.addEventListener("change", () => {
    loc.city = ct.value;
    writeJSON("er_location", loc);
    refreshExperts();
  });
}

/* ============================================================
   Categories + sub-services
   ============================================================ */
function renderCategories() {
  $("categoryGrid").innerHTML = CATEGORIES.map((cat, i) => `
    <button class="category-tile" data-cat="${esc(cat.name)}">
      <span class="cat-circle ${PASTELS[i % PASTELS.length]}">${cat.icon}</span>
      ${esc(cat.name)}
      <span class="cat-count">${cat.services.length} services</span>
    </button>`).join("");
  document.querySelectorAll(".category-tile").forEach((el) => {
    el.addEventListener("click", () => openCategory(el.dataset.cat, null));
  });
}
function openCategory(catName, serviceName) {
  selectedCategory = catName;
  selectedService = serviceName || null;
  const cat = CATEGORIES.find((c) => c.name === catName);
  if (!cat) return;
  $("serviceViewTitle").textContent = cat.icon + " " + cat.name;
  $("subServiceGrid").innerHTML =
    `<button class="subservice-chip ${!selectedService ? "active" : ""}" data-svc="">All ${esc(cat.name)}</button>` +
    cat.services.map((s) => `<button class="subservice-chip ${s === selectedService ? "active" : ""}" data-svc="${esc(s)}">${esc(s)}</button>`).join("");
  document.querySelectorAll(".subservice-chip").forEach((el) => {
    el.addEventListener("click", () => openCategory(catName, el.dataset.svc || null));
  });
  $("serviceExpertsHeading").textContent = selectedService ? "Experts for " + selectedService : "Experts in " + catName;
  showView("service");
  refreshExperts();
}
function doSearch() {
  searchText = $("searchInput").value.trim().toLowerCase();
  if (!searchText) { showView("home"); refreshExperts(); return; }
  // If the search matches a service, jump straight to that service view
  for (const cat of CATEGORIES) {
    const hit = cat.services.find((s) => s.toLowerCase().includes(searchText));
    if (hit) { openCategory(cat.name, hit); return; }
    if (cat.name.toLowerCase().includes(searchText)) { openCategory(cat.name, null); return; }
  }
  showView("home");
  refreshExperts();
}

/* ---------- view switching ---------- */
function showView(view) {
  $("homeView").hidden = view !== "home";
  $("serviceView").hidden = view !== "service";
  $("accountView").hidden = view !== "account";
  // My Account is its own page: hide the home-page furniture while it is open
  const pageMode = view === "account";
  $("banner").hidden = pageMode;
  $("finderCard").hidden = pageMode;
  $("howCard").hidden = pageMode;
  document.querySelectorAll(".ad-slot").forEach((el) => { el.hidden = pageMode; });
  document.querySelectorAll(".bottom-nav button").forEach((b) => {
    b.classList.toggle("active", b.dataset.nav === (view === "account" ? "account" : "home"));
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ============================================================
   Data layer — Supabase when LIVE, localStorage in DEMO mode
   ============================================================ */
const DEMO_USERS_KEY = "er_demo_users";
const DEMO_PROFILES_KEY = "er_demo_profiles";
const DEMO_ENQUIRIES_KEY = "er_demo_enquiries";
const DEMO_SESSION_KEY = "er_demo_session";

/* A few sample experts so demo mode can be seen working.
   They exist ONLY in the visitor's own browser in demo mode. */
function seedDemoProfiles() {
  if (readJSON(DEMO_PROFILES_KEY, null)) return;
  const samples = [
    { name: "Rahul Sharma", service: "Electrician", category: "Home Services", state: "Karnataka", city: "Bengaluru", area: "Koramangala", phone: "9812345670", whatsapp: "9812345670", price_note: "Visiting charge ₹199", experience_years: 6, about: "House wiring, switch boards, fan & light fitting. Same-day service with 30-day work guarantee." },
    { name: "Suresh Patil", service: "Plumber", category: "Home Services", state: "Maharashtra", city: "Pune", area: "Kothrud", phone: "9822345671", whatsapp: "9822345671", price_note: "Visit ₹249, work as per job", experience_years: 9, about: "Leakage, bathroom fitting, pipeline work. Emergency visits available till 10 PM." },
    { name: "Priya Nair", service: "Bridal Makeup", category: "Beauty & Grooming", state: "Kerala", city: "Kochi", area: "Edappally", phone: "9847345672", whatsapp: "9847345672", price_note: "Bridal packages from ₹9,999", experience_years: 7, about: "HD & airbrush bridal makeup, saree draping and hairstyling. Trial session available." },
    { name: "Amit Verma", service: "Maths Tutor", category: "Tutors & Learning", state: "Delhi", city: "New Delhi", area: "Dwarka", phone: "9811345673", whatsapp: "9811345673", price_note: "₹500/hour, first demo class free", experience_years: 11, about: "Class 9–12 maths, CBSE & ICSE. Small batches and personal attention, weekly tests." },
    { name: "Goa Home Services", service: "AC Service & Repair", category: "Home Services", state: "Goa", city: "Panaji", area: "Miramar", phone: "9822345674", whatsapp: "9822345674", price_note: "AC service ₹499", experience_years: 5, about: "Split & window AC service, gas refill and repair across North Goa." },
    { name: "CA Neha Gupta", service: "Chartered Accountant (CA)", category: "Professional Services", state: "Maharashtra", city: "Mumbai", area: "Andheri West", phone: "9819345675", whatsapp: "9819345675", price_note: "Consultation ₹999", experience_years: 8, about: "Income tax, GST and company compliance for freelancers and small businesses." }
  ];
  writeJSON(DEMO_PROFILES_KEY, samples.map((p, i) => ({ ...p, id: "demo-profile-" + i, user_id: "demo-expert", created_at: new Date(Date.now() - i * 86400000).toISOString() })));
}

async function fetchProfiles(filters) {
  if (LIVE) {
    let q = sb.from("expert_profiles").select("*").order("created_at", { ascending: false });
    if (filters.state) q = q.eq("state", filters.state);
    if (filters.city) q = q.eq("city", filters.city);
    if (filters.category) q = q.eq("category", filters.category);
    if (filters.service) q = q.eq("service", filters.service);
    if (filters.userId) q = q.eq("user_id", filters.userId);
    else q = q.eq("status", "approved"); // public lists show approved experts only
    const { data, error } = await q;
    if (error) { console.error(error); return []; }
    return data || [];
  }
  seedDemoProfiles();
  let list = readJSON(DEMO_PROFILES_KEY, []);
  if (filters.state) list = list.filter((p) => p.state === filters.state);
  if (filters.city) list = list.filter((p) => p.city === filters.city);
  if (filters.category) list = list.filter((p) => p.category === filters.category);
  if (filters.service) list = list.filter((p) => p.service === filters.service);
  if (filters.userId) list = list.filter((p) => p.user_id === filters.userId);
  else list = list.filter((p) => !p.status || p.status === "approved");
  if (filters.search) {
    const s = filters.search.toLowerCase();
    list = list.filter((p) => (p.name + " " + p.service + " " + p.category + " " + (p.area || "")).toLowerCase().includes(s));
  }
  return list;
}

async function createProfile(profile) {
  if (LIVE) {
    const { data, error } = await sb.from("expert_profiles").insert(profile).select().single();
    if (error) throw error;
    return data;
  }
  const list = readJSON(DEMO_PROFILES_KEY, []);
  const row = { ...profile, id: newId(), created_at: new Date().toISOString() };
  list.unshift(row);
  writeJSON(DEMO_PROFILES_KEY, list);
  return row;
}
async function updateProfile(id, patch) {
  if (LIVE) {
    const { error } = await sb.from("expert_profiles").update(patch).eq("id", id);
    if (error) throw error;
    return;
  }
  const list = readJSON(DEMO_PROFILES_KEY, []).map((p) => (p.id === id ? { ...p, ...patch } : p));
  writeJSON(DEMO_PROFILES_KEY, list);
}
async function deleteProfile(id) {
  if (LIVE) {
    const { error } = await sb.from("expert_profiles").delete().eq("id", id);
    if (error) throw error;
    return;
  }
  writeJSON(DEMO_PROFILES_KEY, readJSON(DEMO_PROFILES_KEY, []).filter((p) => p.id !== id));
}

async function sendEnquiry(profile, customer) {
  const row = {
    expert_profile_id: profile.id,
    expert_user_id: profile.user_id,
    customer_name: customer.name,
    customer_phone: customer.phone,
    message: customer.message || ""
  };
  if (LIVE) {
    const { error } = await sb.from("enquiries").insert(row);
    if (error) throw error;
    return;
  }
  const list = readJSON(DEMO_ENQUIRIES_KEY, []);
  list.unshift({ ...row, id: newId(), status: "new", created_at: new Date().toISOString() });
  writeJSON(DEMO_ENQUIRIES_KEY, list);
}
async function fetchMyEnquiries(userId) {
  if (LIVE) {
    const { data, error } = await sb.from("enquiries").select("*")
      .eq("expert_user_id", userId).order("created_at", { ascending: false });
    if (error) { console.error(error); return []; }
    return data || [];
  }
  return readJSON(DEMO_ENQUIRIES_KEY, []).filter((e) => e.expert_user_id === userId);
}
async function setEnquiryStatus(id, status) {
  if (LIVE) {
    const { error } = await sb.from("enquiries").update({ status }).eq("id", id);
    if (error) throw error;
    return;
  }
  const list = readJSON(DEMO_ENQUIRIES_KEY, []).map((e) => (e.id === id ? { ...e, status } : e));
  writeJSON(DEMO_ENQUIRIES_KEY, list);
}

/* ============================================================
   Reviews — REAL customer reviews only. A review stays
   'pending' (invisible) until the admin approves it; cards
   show the true average of approved reviews, or "New".
   ============================================================ */
const DEMO_REVIEWS_KEY = "er_demo_reviews";
async function loadReviewSummaries(profiles) {
  const ids = [...new Set((profiles || []).map((p) => p.id))];
  reviewSummary = {};
  if (!ids.length) return;
  let rows = [];
  if (LIVE) {
    const { data, error } = await sb.from("reviews").select("expert_profile_id, rating")
      .eq("status", "approved").in("expert_profile_id", ids);
    if (error) { console.error(error); return; }
    rows = data || [];
  } else {
    rows = readJSON(DEMO_REVIEWS_KEY, []).filter((r) => r.status === "approved" && ids.includes(r.expert_profile_id));
  }
  const acc = {};
  rows.forEach((r) => {
    if (!acc[r.expert_profile_id]) acc[r.expert_profile_id] = { sum: 0, count: 0 };
    acc[r.expert_profile_id].sum += r.rating;
    acc[r.expert_profile_id].count += 1;
  });
  Object.keys(acc).forEach((id) => {
    reviewSummary[id] = { avg: acc[id].sum / acc[id].count, count: acc[id].count };
  });
}
async function fetchApprovedReviews(profileId) {
  if (LIVE) {
    const { data, error } = await sb.from("reviews").select("*")
      .eq("expert_profile_id", profileId).eq("status", "approved")
      .order("created_at", { ascending: false });
    if (error) { console.error(error); return []; }
    return data || [];
  }
  return readJSON(DEMO_REVIEWS_KEY, []).filter((r) => r.expert_profile_id === profileId && r.status === "approved");
}
async function submitReview(profile, review) {
  const row = {
    expert_profile_id: profile.id,
    expert_user_id: profile.user_id,
    customer_name: review.name,
    customer_phone: review.phone,
    rating: review.rating,
    comment: review.comment || "",
    status: "pending"
  };
  if (LIVE) {
    const { error } = await sb.from("reviews").insert(row);
    if (error) throw error;
    return;
  }
  const list = readJSON(DEMO_REVIEWS_KEY, []);
  list.unshift({ ...row, id: newId(), status: "approved", created_at: new Date().toISOString() }); // demo only: no admin to approve
  writeJSON(DEMO_REVIEWS_KEY, list);
}

/* ============================================================
   Expert cards + lists
   ============================================================ */
const PROFILE_STATUS_LABEL = {
  pending: "⏳ Waiting for approval — not public yet",
  approved: "✅ Live — visible to customers",
  rejected: "❌ Rejected by admin",
  disabled: "⏸ Disabled by admin — not public",
  blocked: "🚫 Blocked by admin — not public"
};
function expertCard(p, opts = {}) {
  const sum = reviewSummary[p.id];
  const ratingHtml = sum && sum.count > 0
    ? `<div class="stars">${starRow(sum.avg)} <b>${sum.avg.toFixed(1)}</b> <span class="expert-meta">(${sum.count} review${sum.count === 1 ? "" : "s"}) • ${esc(p.city || "")}</span> <button class="link-btn" data-reviews="${esc(p.id)}">Read reviews</button></div>`
    : `<div class="stars stars-new">✦ New — no reviews yet <span class="expert-meta">• ${esc(p.city || "")}</span></div>`;
  const where = [p.area, p.city, p.state].filter(Boolean).join(", ");
  const statusChip = opts.mine ? `<div class="expert-meta" style="margin-top:6px"><span class="price-note">${esc(PROFILE_STATUS_LABEL[p.status] || PROFILE_STATUS_LABEL.approved)}</span></div>` : "";
  const ownerBtns = opts.mine ? `
    <div class="lead-actions">
      <button class="btn btn-ghost" data-edit="${esc(p.id)}">Edit</button>
      <button class="btn btn-ghost" data-del="${esc(p.id)}">Delete</button>
    </div>` : "";
  return `
  <article class="expert-card">
    ${p.banner_url ? `<img class="expert-banner" src="${esc(p.banner_url)}" alt="" loading="lazy">` : ""}
    <div class="expert-top">
      <div class="avatar ${avatarClass(p.id)}">${p.photo_url ? `<img src="${esc(p.photo_url)}" alt="${esc(p.name)}" loading="lazy">` : esc(initials(p.name))}</div>
      <div>
        <div class="expert-name">${esc(p.name)} <span class="verified" title="Profile on expertRaja">✔</span></div>
        <div class="expert-meta">${esc(p.service)} • ${p.experience_years || 0}+ yrs experience</div>
        ${ratingHtml}
      </div>
    </div>
    ${p.about ? `<p class="expert-about">${esc(p.about)}</p>` : ""}
    ${statusChip}
    <div class="expert-meta">📍 ${esc(where)}</div>
    ${p.price_note ? `<div style="margin-top:8px"><span class="price-note">${esc(p.price_note)}</span></div>` : ""}
    <div class="expert-actions">
      <a class="btn btn-call" href="tel:+91${esc(String(p.phone || "").replace(/\D/g, "").slice(-10))}">📞 Call</a>
      <a class="btn btn-wa" target="_blank" rel="noopener" href="https://wa.me/${esc(waNumber(p.whatsapp))}?text=${encodeURIComponent("Namaste, I found you on expertRaja. I need your service: " + p.service)}">💬 WhatsApp</a>
    </div>
    ${opts.mine ? ownerBtns : `<button class="btn btn-coral enquiry-btn" data-enquiry="${esc(p.id)}">Send Enquiry</button>
    <button class="btn btn-ghost review-btn" data-review="${esc(p.id)}">⭐ Write a Review</button>`}
  </article>`;
}
function bindExpertButtons(container, profiles) {
  container.querySelectorAll("[data-enquiry]").forEach((b) => {
    b.addEventListener("click", () => {
      const p = profiles.find((x) => x.id === b.dataset.enquiry);
      if (p) openEnquiry(p);
    });
  });
  container.querySelectorAll("[data-review]").forEach((b) => {
    b.addEventListener("click", () => {
      const p = profiles.find((x) => x.id === b.dataset.review);
      if (p) openReview(p);
    });
  });
  container.querySelectorAll("[data-reviews]").forEach((b) => {
    b.addEventListener("click", () => {
      const p = profiles.find((x) => x.id === b.dataset.reviews);
      if (p) openReviewsList(p);
    });
  });
  container.querySelectorAll("[data-edit]").forEach((b) => {
    b.addEventListener("click", () => {
      const p = profiles.find((x) => x.id === b.dataset.edit);
      if (p) openProfileForm(p);
    });
  });
  container.querySelectorAll("[data-del]").forEach((b) => {
    b.addEventListener("click", async () => {
      // Two-tap in-page confirm (no native dialog — those get swallowed on some phones/browsers)
      if (b.dataset.armed !== "1") {
        b.dataset.armed = "1";
        b.textContent = "Tap again to confirm delete";
        b.classList.add("btn-coral");
        setTimeout(() => { if (b.isConnected) { b.dataset.armed = ""; b.textContent = "Delete"; b.classList.remove("btn-coral"); } }, 4000);
        return;
      }
      b.disabled = true;
      try {
        await deleteProfile(b.dataset.del);
        refreshExperts(); renderAccount();
      } catch (e) {
        b.disabled = false;
        b.dataset.armed = "";
        b.textContent = "Delete failed — tap to retry";
      }
    });
  });
}
function renderExpertLists(homeProfiles, svcProfiles) {
  $("expertGrid").innerHTML = homeProfiles.map((p) => expertCard(p)).join("");
  $("noExperts").hidden = homeProfiles.length > 0;
  $("expertsNote").textContent = loc.city ? "in " + loc.city : loc.state ? "in " + loc.state : "all India";
  bindExpertButtons($("expertGrid"), homeProfiles);
  if (svcProfiles) {
    $("serviceExpertGrid").innerHTML = svcProfiles.map((p) => expertCard(p)).join("");
    $("noServiceExperts").hidden = svcProfiles.length > 0;
    bindExpertButtons($("serviceExpertGrid"), svcProfiles);
  }
}
async function refreshExperts() {
  // Homepage list — filtered by location + search
  const homeProfiles = await fetchProfiles({ state: loc.state, city: loc.city, search: searchText });
  // Service view list — filtered by category/service + location
  let svcProfiles = null;
  if (selectedCategory) {
    svcProfiles = await fetchProfiles({ state: loc.state, city: loc.city, category: selectedCategory, service: selectedService });
  }
  // Show the cards immediately, then upgrade them with real review ratings
  // when those arrive — the list must never wait on the reviews query.
  renderExpertLists(homeProfiles, svcProfiles);
  await loadReviewSummaries([...homeProfiles, ...(svcProfiles || [])]);
  renderExpertLists(homeProfiles, svcProfiles);
}

/* ============================================================
   Accounts — Supabase Auth (live) / browser accounts (demo)
   ============================================================ */
function setUser(user) {
  currentUser = user;
  const loggedIn = !!user;
  $("accountInfo").textContent = loggedIn
    ? "Namaste, " + user.email + " — you are logged in."
    : "Namaste! Browse services, or join as an expert to get leads.";
}
async function restoreSession() {
  if (LIVE) {
    const { data } = await sb.auth.getSession();
    if (data && data.session) setUser({ id: data.session.user.id, email: data.session.user.email });
    sb.auth.onAuthStateChange((_event, session) => {
      setUser(session ? { id: session.user.id, email: session.user.email } : null);
    });
    return;
  }
  const s = readJSON(DEMO_SESSION_KEY, null);
  if (s) setUser(s);
}
function demoUsers() { return readJSON(DEMO_USERS_KEY, []); }
async function authSignup(email, password) {
  if (LIVE) {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;
    if (data.user) setUser({ id: data.user.id, email: data.user.email });
    return data;
  }
  const users = demoUsers();
  if (users.some((u) => u.email === email)) throw new Error("This email is already registered. Please log in.");
  const user = { id: newId(), email, password };
  users.push(user);
  writeJSON(DEMO_USERS_KEY, users);
  const session = { id: user.id, email: user.email };
  writeJSON(DEMO_SESSION_KEY, session);
  setUser(session);
  return { user };
}
async function authLogin(email, password) {
  if (LIVE) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setUser({ id: data.user.id, email: data.user.email });
    return data;
  }
  const user = demoUsers().find((u) => u.email === email && u.password === password);
  if (!user) throw new Error("Wrong email or password. Please try again, or sign up free.");
  const session = { id: user.id, email: user.email };
  writeJSON(DEMO_SESSION_KEY, session);
  setUser(session);
  return { user };
}
async function authLogout() {
  if (LIVE) { await sb.auth.signOut(); }
  storeRemove(DEMO_SESSION_KEY);
  setUser(null);
  showView("home");
}
/* Google sign-in runs DIRECTLY with Google (their official button +
   signInWithIdToken) so Google's account screen shows "expertRaja".
   The old redirect route made that screen show the long Supabase
   project URL, which looked untrustworthy to customers. If Google's
   script is blocked (some ad-blockers), the old route is the fallback
   behind our own button, so sign-in never fully breaks. */
const GOOGLE_CLIENT_ID = cfg.GOOGLE_CLIENT_ID || "";
let gsiRawNonce = "";
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function setupGoogleButton(tries = 0) {
  if (!LIVE || !GOOGLE_CLIENT_ID) return;
  if (!window.google || !window.google.accounts || !window.google.accounts.id) {
    if (tries < 20) setTimeout(() => setupGoogleButton(tries + 1), 250);
    return;
  }
  gsiRawNonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const hashed = await sha256Hex(gsiRawNonce);
  window.google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: hashed,
    callback: async (resp) => {
      try {
        const { error } = await sb.auth.signInWithIdToken({ provider: "google", token: resp.credential, nonce: gsiRawNonce });
        if (error) throw error;
        closeModal("authModal");
      } catch (err) {
        showAuthError("Google sign-in failed: " + err.message);
        setupGoogleButton(); // a used nonce cannot be reused — render a fresh button
      }
    }
  });
  const wrap = $("googleBtnReal");
  wrap.innerHTML = "";
  window.google.accounts.id.renderButton(wrap, { type: "standard", theme: "outline", size: "large", text: "continue_with", shape: "rectangular", width: 280 });
  wrap.hidden = false;
  // Inline display:none — the .btn class styling overrides the hidden attribute.
  $("googleBtn").style.display = "none";
}
async function authGoogle() {
  if (LIVE) {
    // Fallback only (used when Google's own button could not load):
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) throw error;
    return;
  }
  throw new Error("Google sign-in switches on when the site goes live with its real domain. Please use email sign-up for now — it is free and takes 10 seconds.");
}

/* ============================================================
   My Account — my profiles + my leads
   ============================================================ */
async function renderAccount() {
  if (!currentUser) { openModal("authModal"); return; }
  showView("account");
  const mine = await fetchProfiles({ userId: currentUser.id });
  await loadReviewSummaries(mine);
  $("myProfiles").innerHTML = mine.map((p) => expertCard(p, { mine: true })).join("");
  $("noProfiles").hidden = mine.length > 0;
  bindExpertButtons($("myProfiles"), mine);

  const leads = await fetchMyEnquiries(currentUser.id);
  const profileName = {};
  mine.forEach((p) => { profileName[p.id] = p.name + " (" + p.service + ")"; });
  const fresh = leads.filter((l) => l.status === "new").length;
  $("leadCount").hidden = fresh === 0;
  $("leadCount").textContent = fresh + " new";
  $("myLeads").innerHTML = leads.map((l) => `
    <div class="lead-card">
      <div class="lead-head">
        <b>${esc(l.customer_name)}</b>
        <span class="lead-status ${esc(l.status)}">${esc(l.status)}</span>
      </div>
      <p>For: ${esc(profileName[l.expert_profile_id] || "your profile")} • ${new Date(l.created_at).toLocaleString("en-IN")}</p>
      ${l.message ? `<p>“${esc(l.message)}”</p>` : ""}
      <div class="lead-actions">
        <a class="btn btn-call" href="tel:+91${esc(String(l.customer_phone || "").replace(/\D/g, "").slice(-10))}">📞 Call Customer</a>
        <a class="btn btn-wa" target="_blank" rel="noopener" href="https://wa.me/${esc(waNumber(l.customer_phone))}?text=${encodeURIComponent("Namaste " + l.customer_name + ", thanks for your enquiry on expertRaja.")}">💬 WhatsApp</a>
        ${l.status === "new" ? `<button class="btn btn-ghost" data-lead-contacted="${esc(l.id)}">Mark Contacted</button>` : ""}
        ${l.status !== "closed" ? `<button class="btn btn-ghost" data-lead-close="${esc(l.id)}">Close</button>` : ""}
      </div>
    </div>`).join("");
  $("noLeads").hidden = leads.length > 0;
  document.querySelectorAll("[data-lead-contacted]").forEach((b) =>
    b.addEventListener("click", async () => { await setEnquiryStatus(b.dataset.leadContacted, "contacted"); renderAccount(); }));
  document.querySelectorAll("[data-lead-close]").forEach((b) =>
    b.addEventListener("click", async () => { await setEnquiryStatus(b.dataset.leadClose, "closed"); renderAccount(); }));
}

/* ============================================================
   Modals
   ============================================================ */
function openModal(id) { $(id).hidden = false; }
function closeModal(id) { $(id).hidden = true; }
function initModals() {
  document.querySelectorAll("[data-close]").forEach((b) =>
    b.addEventListener("click", () => closeModal(b.dataset.close)));
  document.querySelectorAll(".modal-backdrop").forEach((bd) =>
    bd.addEventListener("click", (e) => { if (e.target === bd) bd.hidden = true; }));
}

/* ---------- auth modal ---------- */
function showAuthError(msg) { const e = $("authError"); e.textContent = msg; e.hidden = !msg; }
function initAuth() {
  $("logoutBtn").addEventListener("click", authLogout);
  $("googleBtn").addEventListener("click", async () => {
    showAuthError("");
    try { await authGoogle(); } catch (err) { showAuthError(err.message); }
  });
  setupGoogleButton();
  $("signupSubmit").addEventListener("click", async () => {
    showAuthError("");
    const email = $("authEmail").value.trim(), password = $("authPassword").value;
    if (!email || password.length < 6) { showAuthError("Please enter an email and a password of at least 6 characters."); return; }
    try {
      await authSignup(email, password);
      closeModal("authModal");
      alert("Welcome to expertRaja! Your free account is ready.");
    } catch (err) { showAuthError(err.message); }
  });
  $("loginSubmit").addEventListener("click", async () => {
    showAuthError("");
    const email = $("authEmail").value.trim(), password = $("authPassword").value;
    if (!email || !password) { showAuthError("Please enter your email and password."); return; }
    try {
      await authLogin(email, password);
      closeModal("authModal");
    } catch (err) { showAuthError(err.message); }
  });
}

/* ---------- expert profile form ---------- */
function fillCategorySelect(sel, selected) {
  sel.innerHTML = CATEGORIES.map((c) => `<option ${c.name === selected ? "selected" : ""}>${esc(c.name)}</option>`).join("");
}
function fillServiceSelect(sel, catName, selected) {
  const cat = CATEGORIES.find((c) => c.name === catName) || CATEGORIES[0];
  sel.innerHTML = cat.services.map((s) => `<option ${s === selected ? "selected" : ""}>${esc(s)}</option>`).join("");
}
function openProfileForm(existing) {
  if (!currentUser) { openModal("authModal"); return; }
  editingProfileId = existing ? existing.id : null;
  $("profileFormTitle").textContent = existing ? "Edit Expert Profile" : "Create Expert Profile";
  $("profileSave").textContent = existing ? "Save Changes" : "Publish Profile";
  $("profileError").hidden = true;
  fillCategorySelect($("fCategory"), existing ? existing.category : (selectedCategory || CATEGORIES[0].name));
  fillServiceSelect($("fService"), $("fCategory").value, existing ? existing.service : selectedService);
  fillStates($("fState"), existing ? existing.state : loc.state);
  fillCities($("fCity"), $("fState").value, existing ? existing.city : loc.city, "Select city");
  $("fName").value = existing ? existing.name : "";
  $("fArea").value = existing ? (existing.area || "") : "";
  $("fPhone").value = existing ? existing.phone : "";
  $("fWhatsapp").value = existing ? existing.whatsapp : "";
  $("fExperience").value = existing ? (existing.experience_years ?? 1) : 1;
  $("fPrice").value = existing ? (existing.price_note || "") : "";
  $("fAbout").value = existing ? (existing.about || "") : "";
  pendingPhotoFile = null; pendingBannerFile = null;
  photoRemoved = false; bannerRemoved = false;
  $("fPhoto").value = ""; $("fBanner").value = "";
  setPhotoPreview("Photo", existing ? (existing.photo_url || "") : "");
  setPhotoPreview("Banner", existing ? (existing.banner_url || "") : "");
  openModal("profileModal");
}
function initProfileForm() {
  $("fPhoto").addEventListener("change", () => {
    const f = $("fPhoto").files[0];
    if (!f) return;
    pendingPhotoFile = f; photoRemoved = false;
    setPhotoPreview("Photo", URL.createObjectURL(f));
  });
  $("fBanner").addEventListener("change", () => {
    const f = $("fBanner").files[0];
    if (!f) return;
    pendingBannerFile = f; bannerRemoved = false;
    setPhotoPreview("Banner", URL.createObjectURL(f));
  });
  $("fPhotoRemove").addEventListener("click", () => { pendingPhotoFile = null; photoRemoved = true; setPhotoPreview("Photo", ""); });
  $("fBannerRemove").addEventListener("click", () => { pendingBannerFile = null; bannerRemoved = true; setPhotoPreview("Banner", ""); });
  $("fCategory").addEventListener("change", () => fillServiceSelect($("fService"), $("fCategory").value, null));
  $("fState").addEventListener("change", () => fillCities($("fCity"), $("fState").value, "", "Select city"));
  $("joinExpertBtn").addEventListener("click", () => openProfileForm(null));
  $("addProfileBtn").addEventListener("click", () => openProfileForm(null));
  $("profileSave").addEventListener("click", async () => {
    const err = $("profileError");
    const profile = {
      user_id: currentUser.id,
      name: $("fName").value.trim(),
      category: $("fCategory").value,
      service: $("fService").value,
      state: $("fState").value,
      city: $("fCity").value,
      area: $("fArea").value.trim(),
      phone: $("fPhone").value.trim(),
      whatsapp: $("fWhatsapp").value.trim() || $("fPhone").value.trim(),
      experience_years: parseInt($("fExperience").value, 10) || 0,
      price_note: $("fPrice").value.trim(),
      about: $("fAbout").value.trim()
    };
    if (!profile.name || !profile.state || !profile.city) { err.textContent = "Please fill your name, state and city."; err.hidden = false; return; }
    if (profile.phone.replace(/\D/g, "").length < 10) { err.textContent = "Please enter a valid 10-digit phone number — customers will call this number."; err.hidden = false; return; }
    const saveBtn = $("profileSave");
    const saveLabel = editingProfileId ? "Save Changes" : "Publish Profile";
    try {
      if (pendingPhotoFile) { saveBtn.textContent = "Uploading photo…"; profile.photo_url = await prepareProfileImage("photo", pendingPhotoFile); }
      else if (photoRemoved) profile.photo_url = null;
      if (pendingBannerFile) { saveBtn.textContent = "Uploading banner…"; profile.banner_url = await prepareProfileImage("banner", pendingBannerFile); }
      else if (bannerRemoved) profile.banner_url = null;
      saveBtn.textContent = saveLabel;
      if (editingProfileId) { const { user_id, ...patch } = profile; await updateProfile(editingProfileId, patch); }
      else { await createProfile(profile); }
      closeModal("profileModal");
      alert("Your expert profile is live on expertRaja!");
      refreshExperts();
      renderAccount();
    } catch (e2) { saveBtn.textContent = saveLabel; err.textContent = e2.message; err.hidden = false; }
  });
}

/* ---------- enquiry ---------- */
function openEnquiry(profile) {
  enquiryTarget = profile;
  $("enquiryTitle").textContent = "Send Enquiry to " + profile.name;
  $("enquiryError").hidden = true;
  $("enquirySuccess").hidden = true;
  $("enquirySend").hidden = false;
  openModal("enquiryModal");
}
function initEnquiry() {
  $("enquirySend").addEventListener("click", async () => {
    const err = $("enquiryError");
    const name = $("eName").value.trim(), phone = $("ePhone").value.trim(), message = $("eMessage").value.trim();
    if (!name || phone.replace(/\D/g, "").length < 10) {
      err.textContent = "Please enter your name and a valid 10-digit phone number so the expert can reach you.";
      err.hidden = false; return;
    }
    try {
      await sendEnquiry(enquiryTarget, { name, phone, message });
      err.hidden = true;
      $("enquirySuccess").hidden = false;
      $("enquirySend").hidden = true;
      setTimeout(() => closeModal("enquiryModal"), 1600);
    } catch (e2) { err.textContent = e2.message; err.hidden = false; }
  });
}

/* ---------- reviews ---------- */
function paintStarPick() {
  document.querySelectorAll("#rStars button").forEach((b) => {
    b.classList.toggle("active", parseInt(b.dataset.star, 10) <= reviewRating);
  });
}
function openReview(profile) {
  reviewTarget = profile;
  reviewRating = 0;
  paintStarPick();
  $("reviewTitle").textContent = "Rate " + profile.name;
  $("reviewError").hidden = true;
  $("reviewSuccess").hidden = true;
  $("reviewSend").hidden = false;
  $("rName").value = ""; $("rPhone").value = ""; $("rComment").value = "";
  openModal("reviewModal");
}
async function openReviewsList(profile) {
  $("reviewsListTitle").textContent = "Reviews for " + profile.name;
  $("reviewsList").innerHTML = `<p class="empty-note">Loading…</p>`;
  openModal("reviewsListModal");
  const rows = await fetchApprovedReviews(profile.id);
  $("reviewsList").innerHTML = rows.length ? rows.map((r) => `
    <div class="review-item">
      <div><b>${esc(r.customer_name)}</b> <span class="stars">${starRow(r.rating)}</span></div>
      <div class="expert-meta">${new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>
      ${r.comment ? `<p class="expert-about">“${esc(r.comment)}”</p>` : ""}
    </div>`).join("")
    : `<p class="empty-note">No reviews yet. Be the first to review this expert!</p>`;
}
function initReview() {
  document.querySelectorAll("#rStars button").forEach((b) => {
    b.addEventListener("click", () => { reviewRating = parseInt(b.dataset.star, 10); paintStarPick(); });
  });
  $("reviewSend").addEventListener("click", async () => {
    const err = $("reviewError");
    const name = $("rName").value.trim(), phone = $("rPhone").value.trim(), comment = $("rComment").value.trim();
    if (!name || phone.replace(/\D/g, "").length < 10) {
      err.textContent = "Please enter your name and a valid 10-digit phone number.";
      err.hidden = false; return;
    }
    if (!reviewRating) { err.textContent = "Please tap the stars to give a rating."; err.hidden = false; return; }
    try {
      await submitReview(reviewTarget, { name, phone, rating: reviewRating, comment });
      err.hidden = true;
      $("reviewSuccess").hidden = false;
      $("reviewSend").hidden = true;
      setTimeout(() => closeModal("reviewModal"), 1800);
    } catch (e2) { err.textContent = e2.message; err.hidden = false; }
  });
}

/* ============================================================
   Banners / ads — the admin controls these from the admin
   panel (site_banners table). Active 'top' banners replace
   the default slider slides; ad1/ad2/ad3 fill the Ad Space
   slots. If the admin has set none, the defaults stay.
   ============================================================ */
async function loadBanners() {
  if (!LIVE) return;
  try {
    const { data, error } = await sb.from("site_banners").select("*")
      .eq("is_active", true).order("sort_order", { ascending: true });
    if (error || !data) return;
    const tops = data.filter((b) => b.slot === "top");
    if (tops.length && !bannerStarted) {
      $("bannerTrack").innerHTML = tops.map((b) => `
        <div class="banner-slide ad-slide">${b.link_url ? `<a href="${esc(b.link_url)}" target="_blank" rel="noopener">` : ""}<img src="${esc(b.image_url)}" alt="${esc(b.title || "Advertisement")}" loading="lazy">${b.link_url ? "</a>" : ""}</div>`).join("");
    }
    [["ad1", "adSlot1"], ["ad2", "adSlot2"], ["ad3", "adSlot3"]].forEach(([slot, elId]) => {
      const b = data.find((x) => x.slot === slot);
      const el = $(elId);
      if (b && el) {
        el.innerHTML = `${b.link_url ? `<a href="${esc(b.link_url)}" target="_blank" rel="noopener">` : ""}<img src="${esc(b.image_url)}" alt="${esc(b.title || "Advertisement")}" loading="lazy">${b.link_url ? "</a>" : ""}`;
        el.classList.add("ad-filled");
      }
    });
  } catch (e) { /* keep the default banners and Ad Space slots */ }
}

/* ---------- nav + misc wiring ---------- */
function initNav() {
  document.querySelectorAll(".bottom-nav button").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.dataset.nav === "home") { showView("home"); }
      else if (b.dataset.nav === "join") { openProfileForm(null); }
      else if (b.dataset.nav === "account") { renderAccount(); }
      else if (b.dataset.nav === "install") { openInstallBar(); }
    });
  });
  $("backToHome").addEventListener("click", () => { selectedCategory = null; selectedService = null; showView("home"); });
  $("backFromAccount").addEventListener("click", () => showView("home"));
  $("searchBtn").addEventListener("click", doSearch);
  $("searchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
  $("searchInput").addEventListener("input", () => { searchText = $("searchInput").value.trim().toLowerCase(); if (!searchText) refreshExperts(); });
}

/* ============================================================
   Install App prompt — appears exactly 60 seconds after open
   ============================================================ */
let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstallPrompt = e; });
const INSTALL_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000; // "Not now" / ✕ silences the bar for 14 days, not forever
function setInstallSnooze() { storeSet("er_install_snooze_until", String(Date.now() + INSTALL_SNOOZE_MS)); }
function isInstallSnoozed() {
  const t = parseInt(storeGet("er_install_snooze_until") || "0", 10);
  return !!t && Date.now() < t;
}
function hideInstallBar() { const p = $("installPrompt"); if (p) p.hidden = true; }
function snoozeInstall() { setInstallSnooze(); hideInstallBar(); }
function markInstalled() {
  storeSet("er_installed", "1");
  hideInstallBar();
  const nb = $("navInstallBtn");
  if (nb) nb.hidden = true; // no need for an Install button inside the installed app
}
async function openInstallBar() {
  const hint = $("installHint");
  if (await detectInstalled()) {
    hint.textContent = "expertRaja is already installed on this phone ✓ — open it from your home screen.";
  } else {
    hint.textContent = "Add expertRaja to your home screen — faster, one tap away.";
  }
  $("installPrompt").hidden = false;
}
window.addEventListener("appinstalled", markInstalled); // fires when the app is installed (button or browser menu)
async function detectInstalled() {
  if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone) { markInstalled(); return true; }
  if ("getInstalledRelatedApps" in navigator) {
    try {
      const apps = await navigator.getInstalledRelatedApps();
      if (apps && apps.length > 0) { markInstalled(); return true; }
      storeSet("er_installed", "0"); // Chrome's own list is authoritative: the app is NOT on this phone
      return false;
    } catch (e) { /* detection not available — fall through to the remembered flag */ }
  }
  return storeGet("er_installed") === "1";
}
function initInstallPrompt() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* install prompt still works via fallback */ });
  }
  detectInstalled().then((installed) => { if (installed) { const nb = $("navInstallBtn"); if (nb) nb.hidden = true; } });
  // Re-check whenever the visitor returns to this tab — if the app was installed
  // in the meantime (e.g. via the browser menu), the Install button must disappear.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) detectInstalled(); });
  window.addEventListener("pageshow", () => detectInstalled());
  setTimeout(async () => {
    if (isInstallSnoozed()) return;
    if (await detectInstalled()) return; // already installed — never show the prompt
    $("installHint").textContent = "Add expertRaja to your home screen — faster, one tap away.";
    $("installPrompt").hidden = false;
  }, 60000); // exactly 60 seconds after page open
  $("installDismiss").addEventListener("click", snoozeInstall);
  $("installClose").addEventListener("click", snoozeInstall);
  $("installBtn").addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") { markInstalled(); } else { snoozeInstall(); }
      deferredInstallPrompt = null;
      return;
    }
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    $("installHint").textContent = isIOS
      ? "On iPhone: tap the Share button (□↑) at the bottom of Safari, then tap 'Add to Home Screen'."
      : "On Android: tap the ⋮ menu in Chrome, then tap 'Install app' or 'Add to Home screen'.";
    // The hint has been shown — keep the bar up so it can be read, but do not nag on later visits for 14 days.
    // (If they install via the menu while this page is open, "appinstalled" also hides it.)
    setInstallSnooze();
  });
}

/* ============================================================
   Init
   ============================================================ */
document.addEventListener("DOMContentLoaded", async () => {
  if (!LIVE) $("demoNotice").hidden = false;
  initLocation();
  renderCategories();
  initModals();
  initAuth();
  initProfileForm();
  initEnquiry();
  initReview();
  initNav();
  initInstallPrompt();
  await restoreSession();
  refreshExperts();
  // Admin banners load first (they may replace the slider), then the slider starts.
  // If banners are slow, the default slider starts anyway after 2.5 seconds.
  Promise.race([loadBanners(), new Promise((r) => setTimeout(r, 2500))]).then(() => initBanner());
});
