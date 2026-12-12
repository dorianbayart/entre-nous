// The landing page, before it shows (a classic script in <head>): the visitor's device, so that its
// download comes first and the others are hidden without anything moving (landing.css).
(function () {
  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var platform = ios ? 'ios'
    : /Android/.test(ua) ? 'android'
    : /Macintosh/.test(ua) ? 'mac'
    : /Windows/.test(ua) ? 'windows'
    : /Linux/.test(ua) ? 'linux'
    : 'other';
  var html = document.documentElement;
  html.dataset.platform = platform;
  if (platform !== 'ios' && platform !== 'other') html.classList.add('has-app');
})();
