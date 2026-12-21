// Independent fixed-expectation population; outcome success never defines admission.
export const OBSERVATION_ZERO=Object.freeze({requestedA:false,requestedB:false,executed:null,fallback:false,loadError:false,excluded:false,terminalFailure:false});
const obs=changes=>({...OBSERVATION_ZERO,...changes});
export const CASES=Object.freeze([
 {id:'01',assigned:'A',scenario:'filled',observations:obs({requestedA:true,executed:'A'})},
 {id:'02',assigned:'A',scenario:'no-fill',observations:obs({requestedA:true,executed:'A'})},
 {id:'03',assigned:'A',scenario:'two-load-errors',observations:obs({requestedA:true,loadError:true,terminalFailure:true})},
 {id:'04',assigned:'A',scenario:'assignment-only-pending',observations:obs({requestedA:true})},
 {id:'05',assigned:'B',scenario:'execute-A-fallback',observations:obs({requestedA:true,requestedB:true,executed:'A',fallback:true,loadError:true})},
 {id:'06',assigned:'B',scenario:'no-fill',observations:obs({requestedB:true,executed:'B'})},
 {id:'07',assigned:'B',scenario:'post-assignment-exclusion',observations:obs({requestedB:true,excluded:true})},
 {id:'08',assigned:'B',scenario:'normal',observations:obs({requestedB:true,executed:'B'})},
]);
export const EXPECTED_TOTALS=Object.freeze({
 A:{received:4,requestedA:4,requestedB:0,executedA:2,executedB:0,fallback:0,loadError:1,excluded:0,terminalFailure:1},
 B:{received:4,requestedA:1,requestedB:4,executedA:1,executedB:2,fallback:1,loadError:1,excluded:1,terminalFailure:0},
});
export const EXPECTED_OUTCOMES=Object.freeze({A:{executedA:2,executedB:0,notObserved:2},B:{executedA:1,executedB:2,notObserved:1}});
export function receipt(config,page,{assignedAt,sequence=0,final=false}={}){
 return{schemaVersion:1,collectionId:config.id,capability:config.capability,pageId:page.id.padStart(32,'0'),assigned:page.assigned,assignedAt,sequence,observations:final?{...page.observations}:{...OBSERVATION_ZERO}};
}
