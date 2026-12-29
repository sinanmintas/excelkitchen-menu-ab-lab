export function interceptionPatterns(target){
 // Intercept browser write channels and collection pixels. Leave ordinary image
 // GETs native: responsive cancellation can invalidate Fetch interception IDs.
 const writes=['Document','XHR','Fetch','Ping','Other','Preflight'].map(resourceType=>({urlPattern:'*',resourceType,requestStage:'Request'}));
 const collections=['*://*/*collect*','*://*/api/v1/analytics*','*://*/api/v1/visitor*','*://*.doubleclick.net/*','*://*.googleadservices.com/*','*://*.facebook.com/tr*'].map(urlPattern=>({urlPattern,requestStage:'Request'}));
 return [...writes,...collections,{urlPattern:target,requestStage:'Response'}];
}
