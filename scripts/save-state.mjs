import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
export function saveState(git){
  for(let attempt=1;attempt<=3;attempt++){
    git('pull');
    try {git('push');return}
    catch(error){
      if(attempt===3||!/cannot lock ref|non-fast-forward|fetch first/i.test(error.message))throw error;
    }
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    saveState(command=>execFileSync('git',command==='pull'?['pull','--rebase','origin','main']:['push','origin','HEAD:main'],{stdio:'pipe'}));
  }catch{
    console.error('No se pudo guardar el estado. Comprueba los cambios concurrentes y permisos.');
    process.exitCode=1;
  }
}
