export function prebidRequirements(input,config){
  if(input.options?.enablePrebid||config.enablePrebid!==false)throw Error('Container recovery 3.37.4 requires GAM / AdX only.');
  return {required:false,modules:[],issues:[]};
}
