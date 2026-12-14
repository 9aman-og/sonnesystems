(() => {
  const canvas = document.querySelector('#cad');
  const view = document.querySelector('#rotate');
  const tools = document.querySelector('#modeltools');
  const status = document.querySelector('#model-status');
  const picker = tools.querySelector('select');
  const stage = canvas.parentElement;
  const zoom = stage.parentElement.querySelector('[data-detail]');
  const ctx = canvas.getContext('2d');
  const scaleControl = document.querySelector('#cad-scale');
  const touches = new Map();
  let model, yaw, pitch, frame, magnification=1;
  function setScale(percent) {
    scaleControl.value=String(percent);
    magnification=scaleControl.valueAsNumber/100;
    scaleControl.setAttribute('aria-valuetext',scaleControl.value+'%');
    document.querySelector('#cad-percent').textContent=scaleControl.value+'%';
    schedule();
  }
  function reset() {
    yaw = -.47;
    pitch = .32;
    picker.value = '-1';
    setScale(100);
  }
  async function readModel(){
    const response = await fetch('/assets/engineering/glasses.mesh');
    if(!response.ok)throw Error('Model unavailable');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const data = await new Response(stream).arrayBuffer();
    const length = new DataView(data).getUint32(0,true);
    const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,length)));
    let offset = length + 4;
    function take(Type,count){
      const start = offset;
      offset += count * Type.BYTES_PER_ELEMENT;
      return new Type(data.slice(start,offset));
    }
    return parts.map(([name,color,count,size]) => ({
      name,color,count,positions:take(Int16Array,3*count),
      normals:take(Int8Array,3*count),indices:take(Uint16Array,size)
    }));
  }
  // Orthographic projection of the R02 CAD mesh. Depth testing keeps cutouts
  // and overlapping parts visible even on browsers without WebGL.
  function draw(){
    frame = null;
    if(!model || canvas.hidden || !canvas.clientWidth)return;
    const width = Math.round(Math.min(canvas.clientWidth*devicePixelRatio,touches.size?700:1450));
    const height = Math.round(width*canvas.clientHeight/canvas.clientWidth);
    if(canvas.width!==width || canvas.height!==height){canvas.width=width;canvas.height=height}
    const image = ctx.createImageData(width,height);
    const pixels = image.data;
    const depths = new Float32Array(width*height).fill(-Infinity);
    const active = Number(picker.value);
    const parts = model.filter((p,i)=>active===-1||i===active).sort((a,b)=>b.color[3]-a.color[3]);
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    const screen=parts.map(part=>{
      const {count,positions:p,normals:n} = part;
      const v=new Float32Array(count*4);
      for(let j=0,k=0;j<count*3;j+=3,k+=4){
        const z=p[j+2]*cs-p[j]*sn;
        const x=p[j]*cs+p[j+2]*sn, y=z*sp-p[j+1]*cp;
        minX=Math.min(x,minX);minY=Math.min(y,minY);
        maxX=Math.max(x,maxX);maxY=Math.max(y,maxY);
        v[k]=x; v[k+1]=y; v[k+2]=z*cp+p[j+1]*sp;
        const nz=n[j+2]*cs-n[j]*sn,nx=n[j]*cs+n[j+2]*sn;
        const ny=n[j+1]*cp-nz*sp,front=nz*cp+n[j+1]*sp;
        const light=Math.max(0,(-.4*nx+.76*ny+.49*front)/127);
        const edge=Math.pow(1-Math.min(1,Math.abs(front)/127),3);
        v[k+3]=.39+light*1.4+edge*1.7+2.4*Math.pow(light,19);
      }
      return v;
    });
    const scale=magnification*Math.min(width*.84/(maxX-minX||1),height*.73/(maxY-minY||1));
    parts.forEach(({indices,color},index)=>{
      const v=screen[index];
      for(let i=0;i<v.length;i+=4){
        v[i]=(v[i]-(minX+maxX)/2)*scale+width/2;
        v[i+1]=(v[i+1]-(minY+maxY)/2)*scale+height/2;
      }
      for(let i=0;i<indices.length;i+=3){
        const a=indices[i]*4,b=indices[i+1]*4,c=indices[i+2]*4;
        const x0=v[a],y0=v[a+1],bx=v[b]-x0,by=v[b+1]-y0,cx=v[c]-x0,cy=v[c+1]-y0;
        const det=bx*cy-cx*by;
        if(Math.abs(det)<.001)continue;
        const left=Math.max(0,Math.floor(x0+Math.min(0,bx,cx)));
        const right=Math.min(width-1,Math.ceil(x0+Math.max(0,bx,cx)));
        const top=Math.max(0,Math.floor(y0+Math.min(0,by,cy)));
        const bottom=Math.min(height-1,Math.ceil(y0+Math.max(0,by,cy)));
        for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
          const u=((x-x0)*cy-(y-y0)*cx)/det,w=(bx*(y-y0)-by*(x-x0))/det,t=1-u-w;
          if(u<-.0001||w<-.0001||t<-.0001)continue;
          const z=t*v[a+2]+u*v[b+2]+w*v[c+2],k=y*width+x;
          if(z<=depths[k])continue;
          depths[k]=z;
          const intensity=255*(t*v[a+3]+u*v[b+3]+w*v[c+3]);
          const alpha=color[3]<1&&active===-1?.16:1;
          const blend=pixels[k*4+3]===255;
          for(let ch=0;ch<3;ch++){
            const hue=color[ch]*intensity;
            pixels[k*4+ch]=blend?pixels[k*4+ch]*(1-alpha)+hue*alpha:hue;
          }
          pixels[k*4+3]=blend?255:alpha*255;
        }
      }
    });
    ctx.putImageData(image,0,0);
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(draw)}
  view.onclick=async()=>{
    if(!model){
      status.textContent='Loading CAD model…';
      view.disabled=true;
      try {
        model = await readModel();
        model.forEach((p,i)=>picker.add(new Option(p.name,i)));
        reset();
      }catch{
        status.textContent='3D is unavailable here. Open Design files to download the original model.';
        return;
      }finally{view.disabled=false}
    }
    const open=canvas.hidden;
    tools.hidden=canvas.hidden=!open;
    view.setAttribute('aria-pressed',String(open));
    view.textContent=open?'Show render':'View in 3D';
    zoom.hidden=open;
    stage.classList.toggle('rotating',open);
    document.querySelector('#cad-zoom').hidden=!open;
    status.textContent=open?'Drag or use arrow keys to rotate. Pinch or use the slider to zoom.':'';
    if(open){schedule();canvas.focus({preventScroll:true})}
  };
  scaleControl.oninput=()=>setScale(scaleControl.valueAsNumber);
  canvas.onpointerdown=e=>{
    if(e.button!==0 || touches.size>=2)return;
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,e);
  };
  const span=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  canvas.onpointermove=e=>{
    const previous=touches.get(e.pointerId);
    if(!previous)return;
    touches.set(e.pointerId,e);
    if(touches.size===2) {
      const other=[...touches.values()].find(p=>p.pointerId!==e.pointerId);
      const distance=span(previous,other);
      if(distance>1)setScale(100*magnification*span(e,other)/distance);
      return;
    }
    yaw+=(e.clientX-previous.clientX)*.011;
    pitch+=(e.clientY-previous.clientY)*.011;
    schedule();
  };
  canvas.onlostpointercapture=e=>{touches.delete(e.pointerId);schedule()};
  canvas.onkeydown=e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(['+','=','-','0'].includes(e.key)){
      e.preventDefault();
      setScale(e.key==='0'?100:scaleControl.valueAsNumber+(e.key==='-'?-10:10));
      return;
    }
    if(!e.key.startsWith('Arrow'))return;
    e.preventDefault();
    yaw+=e.key==='ArrowLeft'?-.14:e.key==='ArrowRight'?.14:0;
    pitch+=e.key==='ArrowUp'?-.14:e.key==='ArrowDown'?.14:0;
    schedule();
  };
  picker.onchange=()=>setScale(100);
  document.querySelector('#reset-cad').onclick=reset;
  new ResizeObserver(schedule).observe(stage);
  document.querySelector('.device-lead .action').addEventListener('click',()=>{
    if(canvas.hidden&&!view.disabled)view.click();
  });
  if(location.hash==='#glasses')view.click();
})()
