// Vinext waits for metadata in its HTML-only crawler mode. This request
// stays inside the local worker; every visitor receives the same file.
export async function staticPage(worker,route,assets,context){
  const headers={accept:'text/html','user-agent':'ChollosAlDia-StaticExport Twitterbot'};
  const url=new URL(route,'https://chollosaldia.com');
  const request=target=>worker.fetch(new Request(target,{headers}),{ASSETS:assets},context);
  const response=await request(url);
  const location=response.headers.get('location');
  return response.status>=300&&response.status<400&&location?request(new URL(location,url)):response;
}
