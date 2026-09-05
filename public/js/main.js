document.addEventListener('DOMContentLoaded', function () {
  var shareBtn = document.getElementById('shareBtn');
  if (shareBtn) {
    shareBtn.addEventListener('click', function () {
      var videoId = shareBtn.getAttribute('data-video-id');
      fetch('/video/' + videoId + '/share', { method: 'POST' })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (data.url && navigator.clipboard) {
            navigator.clipboard.writeText(data.url);
          }
          var countEl = document.getElementById('shareCount');
          if (countEl && typeof data.shares === 'number') countEl.textContent = data.shares;
          var label = document.getElementById('shareLabel');
          if (label) {
            var original = label.textContent;
            label.textContent = 'Link copied!';
            setTimeout(function () { label.textContent = original; }, 1800);
          }
        })
        .catch(function () {});
    });
  }
});
