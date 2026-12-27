export function prebidRequirements(input,config){
  if(input.options?.enablePrebid||config.enablePrebid!==false)throw Error('Publisher integration 3.37.3 requires GAM / AdX only.');
  return {required:false,modules:[],issues:[]};
}
