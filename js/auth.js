// Shared account/session helpers, loaded on every page after the Supabase
// CDN script and before each page's own inline script. The URL and anon key
// below are public by design (same as API_BASE elsewhere in this codebase) -
// the anon key only works within the RLS policies set on the project.
(function () {
  var SUPABASE_URL = "https://prsynlyqglqoxnotngyi.supabase.co";
  var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByc3lubHlxZ2xxb3hub3RuZ3lpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk1Njc0ODgsImV4cCI6MjEwNTE0MzQ4OH0.9PDF4kfogFsQq1LIVDbIhx0rEE93J6cE8Ev8yEC-ATw";

  window.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // Called on every page load to show "Sign in" or "My bookings / Sign out"
  // in the header's #authNav slot, depending on whether there's a session.
  function renderAuthNav() {
    var el = document.getElementById("authNav");
    if (!el) return;
    window.sb.auth.getSession().then(function (r) {
      var session = r.data && r.data.session;
      if (session && session.user) {
        el.innerHTML =
          '<a href="my-bookings.html" class="nav-link">My bookings</a>' +
          '<button type="button" class="nav-link" id="authSignOut">Sign out</button>';
        var btn = document.getElementById("authSignOut");
        if (btn) btn.addEventListener("click", function () {
          window.sb.auth.signOut().then(function () { window.location.href = "index.html"; });
        });
      } else {
        el.innerHTML = '<a href="account.html" class="nav-link">Sign in</a>';
      }
    });
  }

  window.AUTH = { renderAuthNav: renderAuthNav, escapeHtml: escapeHtml };
  document.addEventListener("DOMContentLoaded", renderAuthNav);
})();
