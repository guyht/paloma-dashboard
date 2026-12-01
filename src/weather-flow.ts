export function flowBudget(screenWidth:number,screenHeight:number) {
  if(screenWidth<16||screenHeight<16) return null
  const scale=Math.min(.82,960/screenWidth,500/screenHeight)
  return {
    width:Math.floor(screenWidth*scale),height:Math.floor(screenHeight*scale),
    count:Math.min(150,Math.max(75,Math.ceil(screenWidth*screenHeight/4500)))
  }
}

// Screen-relative displacement visualizes the data direction, not distance
// traveled in simulated time. Bounding both elapsed time and displacement
// keeps fast winds from leaping over NoData cells or across the screen.
export function advanceParticle(x:number,y:number,velocity:readonly [number,number],dt:number,width:number,height:number,gain=1):[number,number]|null {
  const [east,north]=velocity
  const speed=Math.hypot(east,north)
  if(!Number.isFinite(speed)||speed===0||dt<=0) return null
  const step=Math.min(dt,60)*Math.min(.08, speed*.008*gain)
  const nextX=x+ease(east/speed)*step, nextY=y-ease(north/speed)*step
  return nextX<0||nextY<0||nextX>=width||nextY>=height?null:[nextX,nextY]
}
function ease(n:number){return Math.min(1,Math.max(-1,n))}
