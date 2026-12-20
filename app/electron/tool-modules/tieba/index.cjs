const {registerTieba}=require('../../tools.cjs');
module.exports={apiVersion:1,activate(registry,context){registerTieba(registry,context);}};
