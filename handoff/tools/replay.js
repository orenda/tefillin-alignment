async ()=>{
 const {loadModel}=await import('./camera.js');
 const versions=await Promise.all(['v5','v6'].map(n=>import('./'+n+'.js')));
 let sessions;
 window.start=async()=>{
  sessions=[];
  for(const view of ['full','crop']){
   const model=await loadModel(), c=document.createElement('canvas');
   const ctx=c.getContext('2d',{willReadFrequently:true});
   sessions.push({view,model,c,ctx,tests:versions.map(v=>({detect:v.createDetector(),history:[]}))});
  }
 };
 window.finish=()=>sessions.forEach(s=>s.model.close());
 window.batch=async ([images,hz,k,[x,y,side]])=>{
  const rows=[];
  for (const image of images) {
   const img=await createImageBitmap(new Blob([Uint8Array.fromBase64(image)],{type:'image/png'}));
   const now=(++k)*1000/hz;
   const r={};
   for(const {view,model,c,ctx,tests} of sessions){
    const full=view==='full';
    c.width=c.videoWidth=full?640:480;c.height=c.videoHeight=full?Math.round(img.height*640/img.width):480;
    if(full)ctx.drawImage(img,0,0,c.width,c.height);
    else ctx.drawImage(img,x,y,side,side,0,0,480,480);
    const [face]=model.detectForVideo(c,now).faceLandmarks;
    r[view]=tests.map(({detect,history})=>{
     const {state,tracking}=detect(c,face,history,now);
     return {state,tracking};
    });
   }
   img.close();rows.push(r);
  }
  return rows
 };
}
