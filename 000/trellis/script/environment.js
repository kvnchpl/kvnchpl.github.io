import {hash,nextEcologicalRandom} from './random.js';
import {growPlant} from './state.js';
const EPS=1e-9;
const require=(ok,message)=>{if(!ok)throw Error(message);};
const bounded=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const snap=n=>Math.abs(n)<EPS?0:Math.abs(n-1)<EPS?1:n;
// Authored nonfreezing environment. Retain the established stream identity
// and checkpoint configuration so previously saved gardens continue exactly.
export function createWeatherState(seed,plant,{persistence=.75}={}) {
 require(Number.isSafeInteger(seed)&&seed>=0&&seed<=4294967295,'Invalid weather seed');
 require(plant?.moistureUse>0&&bounded(persistence,0,1)&&persistence<1,'Invalid environment');
 return {ecologyState:hash(seed,'stochastic-water-timing-2'),config:{mode:'environment',persistence,spread:.5,mulchFactor:.5,initialReserve:20,startSeason:1,profiles:[{wetFrequency:.45,rainMean:18,demand:7},{wetFrequency:.60,rainMean:22,demand:10},{wetFrequency:.30,rainMean:16,demand:16},{wetFrequency:.50,rainMean:20,demand:10}],response:'demand-met',arrival:'seeded',allocation:'proportional',substeps:1}};
}
export function sampleWeather(state,forcing=null) {
 const season=(state.config.startSeason+Math.floor(state.week/13))%4,p=state.config.profiles[season];
 const occurrence=nextEcologicalRandom(state),amount=nextEcologicalRandom(state);
 const probability=state.wet===null?p.wetFrequency:(1-state.config.persistence)*p.wetFrequency+state.config.persistence*Number(state.wet);
 const wet=occurrence<probability,weather={season,wet,rain:wet?p.rainMean*(1+state.config.spread*(2*amount-1)):0,demand:p.demand,sampledDay:Math.floor(nextEcologicalRandom(state)*7)};
 if(forcing){require(typeof forcing.wet==='boolean'&&bounded(forcing.rain,0,100)&&bounded(forcing.demand,0,100),'Invalid forced weather');require(forcing.wet||forcing.rain===0,'Dry weather cannot carry rain');const{wet,rain,demand}=forcing;Object.assign(weather,{wet,rain,demand});if(forcing.sampledDay!==undefined){require(Number.isInteger(forcing.sampledDay)&&bounded(forcing.sampledDay,0,6),'Invalid forced arrival');weather.sampledDay=forcing.sampledDay;}}
 state.wet=weather.wet;return weather;
}
export function allocateWater(reserve,rain,evapDemand,plantDemand,allocation='proportional') {
 require(allocation==='proportional'&&[reserve,rain,evapDemand,plantDemand].every(n=>bounded(n,0,100)),'Invalid water account');
 const available=Math.min(100,reserve+rain),overflow=Math.max(0,reserve+rain-100),requested=evapDemand+plantDemand;
 const factor=requested===0?0:Math.min(1,available/requested),evaporation=evapDemand*factor,uptake=plantDemand*factor,end=available-evaporation-uptake;
 return {reserve:end<EPS?0:end,overflow,evaporation,uptake};
}
export function growWithWater(tile,plant,carried,support) {
 require(bounded(carried,0,1)&&carried<1&&bounded(support,0,1),'Invalid supported time');
 const next={...tile},immature=tile.growthStage!==plant.growthStages.at(-1);
 let credit=immature?snap(carried+support):0;
 const whole=immature?Math.floor(credit+EPS):0;
 if(whole){require(whole===1,'Invalid growth interval');const definition={...plant,moistureUse:0,fertilityUse:0,moistureResponse:undefined},result=growPlant(Object.freeze({...next}),definition);require(result.moisture===next.moisture&&result.fertility===next.fertility,'Growth changed accounted water');Object.assign(next,result);credit=Math.max(0,snap(credit-whole));}
 if(next.growthStage===plant.growthStages.at(-1))credit=0;
 require(bounded(credit,0,1)&&credit<1,'Invalid growth carry');return {tile:next,credit,credited:whole,immature};
}
