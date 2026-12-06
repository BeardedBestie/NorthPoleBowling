// Runs from the page head, before the game's main script has downloaded, so the biggest files are
// already on their way while that script loads. The game picks these requests up instead of starting its own.
(function () {
  var early = { models: {}, music: {} };
  window.__npbEarly = early;

  var models = [
    '/models/elf.glb',
    '/models/outhouse_elf.glb',
    '/models/SantasHouse.glb',
    '/models/cottage.glb',
    '/models/outhouse.glb',
    '/models/tree1.glb',
    '/models/tree2.glb',
    '/models/tree3.glb'
  ];

  function fetchModels() {
    models.forEach(function (url) {
      early.models[url] = fetch(url);
      // The game reports a failed model itself; this only stops an unhandled-rejection warning
      early.models[url].catch(function () {});
    });
  }

  // Returning players already hold the models in Cache Storage: nothing to download
  if ('caches' in window) {
    caches
      .match(models[0])
      .then(function (hit) {
        if (!hit) fetchModels();
      })
      .catch(fetchModels);
  } else {
    fetchModels();
  }

  try {
    var music = new Audio();
    music.preload = 'auto';
    music.src = '/audio/music-splash.mp3';
    music.load();
    early.music['music-splash'] = music;
  } catch (e) {
    // The game loads the music itself
  }
})();
