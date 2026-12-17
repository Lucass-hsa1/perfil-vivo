import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { coletar, ErroColeta, type Coletado } from 'perfil-vivo-coleta';
import { arquivos, codigoReadme, FIM, INICIO, trocarNoReadme } from 'perfil-vivo-motor';
import { lerEntradas } from './entradas.ts';
import { baixarFoto } from './foto.ts';

// Comandos do GitHub Actions: o texto vai numa linha só, com % e quebras trocados
const aviso = (tipo: 'error' | 'warning' | 'notice', texto: string) =>
  console.log(`::${tipo} title=Perfil Vivo::${texto.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);

const PAUSA = Number(process.env.PERFIL_VIVO_PAUSA ?? 5000);

const PACIENCIA = 2 * 60_000;

/**
 * Rede falha de vez em quando: tenta três vezes, com pausa maior a cada uma. Limite de consultas que volta em até dois
 * minutos (o da busca, usado em quem tem mais de 100 projetos) também vale a espera. Erro que não vai mudar sai na hora.
 */
async function insistir<T>(f: () => Promise<T>): Promise<T> {
  for (let k = 1; ; k++) try { return await f(); } catch (e) {
    let pausa = PAUSA * k;
    if (e instanceof ErroColeta && e.motivo !== 'rede') {
      const falta = e.motivo === 'limite' && e.voltaEm ? e.voltaEm.getTime() - Date.now() : Infinity;
      if (falta > PACIENCIA) throw e;
      pausa = Math.max(falta, 0) + 1000;
    }
    if (k === 3) throw e;
    await new Promise((ok) => setTimeout(ok, pausa));
  }
}

async function principal(): Promise<void> {
  const raiz = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const { usuario, token, readme, receita } = lerEntradas(process.env);

  const { perfil, fotoUrl }: Coletado = await insistir(() => coletar(usuario, { token, api: process.env.GITHUB_API_URL, site: process.env.GITHUB_SERVER_URL }));
  const { cards } = receita;
  if (cards.some((c) => c.id === 'album' || c.id === 'retrato')) {
    // Sem a foto o motor desenharia um bicho no lugar do rosto. Melhor deixar os cards de ontem.
    perfil.foto = await insistir(() => baixarFoto(fotoUrl)).catch((e) => { throw new Error(`Não deu para abrir a foto do perfil (${e.message}).`); });
  }

  // Primeiro desenha tudo, depois grava: se algo falhar no meio, os cards de ontem continuam inteiros
  const prontos = arquivos(perfil, receita);
  if (readme && existsSync(join(raiz, readme))) {
    const antes = readFileSync(join(raiz, readme), 'utf8'), depois = trocarNoReadme(antes, codigoReadme(perfil, receita));
    if (depois === null) aviso('notice', `O ${readme} não tem as marcas ${INICIO} e ${FIM}, então só os arquivos da pasta ${receita.pasta} foram atualizados.`);
    else prontos.push({ nome: readme, texto: depois });
  }
  // Link simbólico no caminho poderia levar a escrita para fora do repositório
  for (const { nome } of prontos) nome.split('/').reduce((pai, parte) => {
    const aqui = join(pai, parte);
    if (lstatSync(aqui, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${nome} passa por um link simbólico.`);
    return aqui;
  }, raiz);
  const mudaram = prontos.filter(({ nome, texto }) => !existsSync(join(raiz, nome)) || readFileSync(join(raiz, nome), 'utf8') !== texto);
  for (const { nome, texto } of mudaram) {
    mkdirSync(dirname(join(raiz, nome)), { recursive: true });
    writeFileSync(join(raiz, nome), texto);
  }
  console.log(`${perfil.login}: ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}, ${prontos.length} arquivos conferidos, ${mudaram.length} com mudança.`);
}

principal().catch((e) => {
  const volta = e instanceof ErroColeta && e.voltaEm ? ` Volta às ${e.voltaEm.toISOString().slice(11, 16)} (UTC).` : '';
  aviso('error', `${e instanceof Error ? e.message : e}${volta} Nenhum card foi alterado.`);
  process.exitCode = 1;
});
