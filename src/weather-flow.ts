export function flowBudget(screenWidth:number,screenHeight:number,pixelRatio=1) {
  if(screenWidth<16||screenHeight<16) return null
  const portrait=screenHeight>screenWidth
  const scale=Math.min(Math.max(1,Math.min(pixelRatio,1.65)),(portrait?680:960)/screenWidth,(portrait?1240:690)/screenHeight,Math.sqrt(780_000/(screenWidth*screenHeight)))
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

export type FlowPoint = [number,number]
type FlowVector = readonly [number,number]
type Field = (x:number,y:number)=>FlowVector|null

// A midpoint step uses the local direction rather than chopping the visible
// head into straight stamps from the previous timestep.
export function advanceThroughField(x:number,y:number,field:Field,dt:number,width:number,height:number,gain=1):FlowPoint|null {
  const start=field(x,y)
  if(!start)return null
  const half=advanceParticle(x,y,start,dt*.5,width,height,gain)
  if(!half)return null
  const mid=field(...half)
  if(!mid)return null
  const next=advanceParticle(x,y,mid,dt,width,height,gain)
  if(!next||!field(...next)||!field((x+next[0])*.5,(y+next[1])*.5))return null
  return next
}

// Integrate against the field to draw one coherent streamline behind a head.
// Direction is normalized because trail length is a display-space budget.
export function traceTail(x:number,y:number,field:Field,length:number,steps:number):FlowPoint[] {
  const trail:FlowPoint[]=[[x,y]]
  const spacing=length/steps
  for(let i=0;i<steps;i++){
    const start=field(x,y)
    if(!start)break
    const speed=Math.hypot(...start)
    if(!speed)break
    const mid=field(x-start[0]*spacing/(2*speed),y+start[1]*spacing/(2*speed))
    if(!mid)break
    const middleSpeed=Math.hypot(...mid)
    if(!middleSpeed)break
    const nextX=x-mid[0]*spacing/middleSpeed,nextY=y+mid[1]*spacing/middleSpeed
    if(!field(nextX,nextY)||!field((x+nextX)*.5,(y+nextY)*.5))break
    x=nextX;y=nextY
    trail.push([x,y])
  }
  return trail
}
