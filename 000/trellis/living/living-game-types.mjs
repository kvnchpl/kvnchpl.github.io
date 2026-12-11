import { createLivingGarden, MAX_WEEKS } from "./living-garden.mjs";
import { advanceWithRecruitment } from "./living-propagation.mjs";
export const GAME_TYPES = Object.freeze({
  tending: Object.freeze({label:"Garden tending", spread:false, seedRain:false}),
  spreading: Object.freeze({label:"Growing landscape", spread:true, seedRain:true, reservePlayer:true}),
});
export function createPlayableGarden(authored, {gameType="tending", ...options}={}) {
  if (!Object.hasOwn(GAME_TYPES,gameType)) throw Error("Unknown garden game type.");
  let garden=createLivingGarden(authored,options), undo=null;
  if(gameType==="tending") { Object.defineProperty(garden,"gameType",{value:gameType});return garden; }
  const api={gameType,snapshot:()=>garden.snapshot(),creditAt:(...a)=>garden.creditAt(...a),establishSeedlings:p=>garden.establishSeedlings(p),dispatch(command){
    const line=command?.type==="debug"&&typeof command.line==="string"?command.line.trim():"";
    if(line==="undo"&&undo){garden=undo;undo=null;return{status:"changed",message:"Restored the garden before the advance."};}
    if(command?.type==="completeDay"||/^advance \d+$/.test(line)){
      const count=command.type==="debug"?Number(line.split(" ")[1]):1,before=garden;
      if(!Number.isSafeInteger(count)||count<1||count>MAX_WEEKS-garden.week)return{status:"blocked",message:"Advance must fit the remaining window."};
      try{
        for(let i=0;i<count;i++) garden=advanceWithRecruitment(authored,garden,{...GAME_TYPES[gameType],watered:false,forcing:command.forcing??null}).garden;
        undo=command.type==="debug"?before:null;return{status:"changed",dayComplete:false};
      }catch(e){garden=before;return{status:"blocked",message:e.message};}
    }
    const result=garden.dispatch(command);if(result.status==="changed")undo=null;return result;
  }};
  for(const key of ["rules","state","week","observation","responses","footprint","composition","relationships"])Object.defineProperty(api,key,{enumerable:true,get:()=>garden[key]});
  return api;
}
