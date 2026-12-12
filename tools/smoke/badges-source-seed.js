// F559/T143: adds tools/smoke/badges-source.json (an app with a source category) as a source, for the source-app page's corner badge shot.
(async()=>{const b=await import('./backend.js');await b.getBackend().addSource(location.origin+'/fx/badges-source.json');return 'ok'})()
