// Run against the local storefront with PW_MODULE pointing to Playwright.
const {chromium}=require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
 for(const width of [390,360,1440]){
 const page=await browser.newPage({viewport:{width,height:width===1440?900:844}});
 await page.goto(process.env.PREVIEW_URL || 'http://localhost:4390/',{waitUntil:'domcontentloaded'});
 const first=page.locator('.catalogueMain .dealCard').first();
 await first.waitFor();
 const price=await first.locator('.priceCurrent strong').boundingBox();
 const photo=await first.locator('.imageWrap').boundingBox();
 const title=await first.locator('h3').boundingBox();
 const columns=await page.locator('.catalogueMain .dealGrid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
 console.log({width,columns,priceBottom:price.y+price.height});
 if(width<600){assert.ok(photo.x+photo.width<=title.x+1);assert.ok(price.y+price.height<=844);}
 else assert.equal(columns,3);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(width===1440)await page.locator('#ofertas').evaluate(el=>el.scrollIntoView({behavior:'instant'}));
 await page.screenshot({path:'../portada-compra-'+width+'.png'});
 await page.close();
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
