// B727: adds the 500-app scroll-source.json (icons at /fxicon/) as a source.
(async()=>{const b=await import('./backend.js');await b.getBackend().addSource(location.origin+'/fx/scroll-source.json');return 'ok'})()
