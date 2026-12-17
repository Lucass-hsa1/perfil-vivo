// Ensaia a Action sem o GitHub: cria um repositório de perfil e um remoto em pastas temporárias, lê o workflow que a
// página entrega e o action.yml, e executa os mesmos passos que o GitHub executaria, inclusive o commit e o push.
// Uso: npm run ensaiar -- torvalds
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { CARDS, FIM, INICIO, workflow } from 'perfil-vivo-motor';

const usuario = process.argv[2] ?? 'octocat', aqui = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'perfil-vivo-ensaio-')), repo = join(dir, 'repo');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(dir, 'remoto.git')]);
execFileSync('git', ['clone', '-q', join(dir, 'remoto.git'), repo], { stdio: 'ignore' });
git('checkout', '-q', '-B', 'main');
writeFileSync(join(repo, 'README.md'), `# ${usuario}\n\n${INICIO}\n${FIM}\n`);
git('add', '--all');
git('-c', 'user.name=ensaio', '-c', 'user.email=ensaio@example.com', 'commit', '-qm', 'Começo');
git('push', '-q', '-u', 'origin', 'main');

const receita = { cards: Object.keys(CARDS).map((id) => ({ id, movimento: CARDS[id].movimentos[1] })), cor: 'asfalto', foto: 'vitral', idioma: 'pt', temas: ['dia', 'noite'], pasta: 'assets' };
const passos = parse(workflow(receita, 'x/perfil-vivo@v1')).jobs.desenhar.steps, acao = parse(readFileSync(join(aqui, 'action.yml'), 'utf8'));
const usar = passos.find((p) => p.uses?.startsWith('x/')), guardar = passos.find((p) => p.run);
for (const k of Object.keys(usar.with)) if (!acao.inputs[k]) throw new Error(`O workflow manda "${k}", que o action.yml não conhece.`);
const valor = (v) => String(v).replace('${{ github.repository_owner }}', usuario).replace('${{ github.token }}', process.env.GITHUB_TOKEN ?? '');
const env = { PATH: process.env.PATH, HOME: dir, GITHUB_WORKSPACE: repo, GITHUB_REPOSITORY_OWNER: usuario };
for (const [k, i] of Object.entries(acao.inputs)) env[`INPUT_${k.toUpperCase()}`] = valor(usar.with[k] ?? i.default);
for (const vez of [1, 2]) {
  execFileSync('node', [join(aqui, acao.runs.main)], { env, stdio: 'inherit', cwd: repo });
  execFileSync('bash', ['-e', '-c', guardar.run], { env, cwd: repo, stdio: 'ignore' });
  console.log(`Rodada ${vez}: ${git('rev-list', '--count', 'origin/main')} commits no remoto, ${git('status', '--porcelain') || 'nada pendente'}`);
}
console.log(git('log', '-1', '--stat=70', '--format=%an: %s').split('\n').filter((l, i, t) => i < 5 || i === t.length - 1).join('\n'));
console.log(`Repositório do ensaio: ${repo}`);
