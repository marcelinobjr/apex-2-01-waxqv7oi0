/**
 * circuitCalendarData — dados VISUAIS da etapa 5 (Calendário) da Carreira
 * Personalizada. APEX201-REDESIGN-CALENDARIO.
 *
 * O que vive aqui:
 *  - o mapa EXPLÍCITO CIR-XXXX -> arquivo em circuitos_imagens/ do repo
 *    oficial da 2.01 (github.com/marcelinobjr/apex-2-01-waxqv7oi0), seguindo
 *    APEX-ASSET-CANON-01 (única fonte de assets do projeto);
 *  - o histórico dos circuitos, do historico_circuitos.csv do mesmo repo
 *    (dados complementares da ficha individual).
 *
 * O mapeamento é por IDENTIFICADOR (CIR-XXXX) — nunca por posição no
 * calendário, país ou aproximação de nome. Os nomes de arquivo seguem a
 * MESMA convenção dos SVGs oficiais do catálogo (assets.circuit em
 * src/lib/assets.ts): sem acento, com sublinhado nos compostos.
 * Campos originais do catálogo (imagem/svgPath) permanecem intocados —
 * fotografia, traçado e histórico são informações independentes.
 */

/** URL base crua (referência de documentação e origem canônica). */
export const CIRCUIT_PHOTOS_BASE =
  'https://raw.githubusercontent.com/marcelinobjr/apex-2-01-waxqv7oi0/main/circuitos_imagens'

/**
 * Mapa explícito: id do circuito no catálogo do jogo -> nome do arquivo
 * no repo oficial (pasta circuitos_imagens/, 43 JPGs).
 */
export const CIRCUIT_PHOTO_FILES: Record<string, string> = {
  'CIR-0001': '01-Australia.jpg',
  'CIR-0002': '02-China.jpg',
  'CIR-0003': '03-Japao.jpg',
  'CIR-0004': '04-Bahrein.jpg',
  'CIR-0005': '05-Arabia_Saudita.jpg',
  'CIR-0006': '06-Miami.jpg',
  'CIR-0007': '07-Canada.jpg',
  'CIR-0008': '08-Monaco.jpg',
  'CIR-0009': '09-Barcelona.jpg',
  'CIR-0010': '10-Madrid.jpg',
  'CIR-0011': '11-Austria.jpg',
  'CIR-0012': '12-Silverstone.jpg',
  'CIR-0013': '13-Belgica.jpg',
  'CIR-0014': '14-Hungria.jpg',
  'CIR-0015': '15-Holanda.jpg',
  'CIR-0016': '16-Monza.jpg',
  'CIR-0017': '17-Azerbaijao.jpg',
  'CIR-0018': '18-Singapura.jpg',
  'CIR-0019': '19-USA.jpg',
  'CIR-0020': '20-Mexico.jpg',
  'CIR-0021': '21-Brasil.jpg',
  'CIR-0022': '22-Las_Vegas.jpg',
  'CIR-0023': '23-Qatar.jpg',
  'CIR-0024': '24-Abu_Dhabi.jpg',
  'CIR-0025': '25-Imola.jpg',
  'CIR-0026': '26-Portimao.jpg',
  'CIR-0027': '27-Istambul.jpg',
  'CIR-0028': '28-Sepang.jpg',
  'CIR-0029': '29-Nurburgring.jpg',
  'CIR-0030': '30-Hockenheim.jpg',
  'CIR-0031': '31-Paul_Ricard.jpg',
  'CIR-0032': '32-Magny_Cours.jpg',
  'CIR-0033': '33-Adelaide.jpg',
  'CIR-0034': '34-Estoril.jpg',
  'CIR-0035': '35-Kyalami.jpg',
  'CIR-0036': '36-Jerez.jpg',
  'CIR-0037': '37-Mugello.jpg',
  'CIR-0038': '38-Indianapolis.jpg',
  'CIR-0039': '39-Fuji.jpg',
  'CIR-0040': '40-Jacarepagua.jpg',
  'CIR-0041': '41-Brasilia.jpg',
  'CIR-0042': '42-Goiania.jpg',
  'CIR-0043': '43-Sochi.jpg',
}

/** URL da foto panorâmica oficial do circuito (ou null se sem mapeamento). */
export function circuitPhotoUrl(circuitId: string): string | null {
  const file = CIRCUIT_PHOTO_FILES[circuitId]
  return file ? `${CIRCUIT_PHOTOS_BASE}/${file}` : null
}

/**
 * História dos circuitos — do historico_circuitos.csv do repo oficial.
 * Chave = id do circuito. Circuito sem registro fica sem texto: a ficha
 * mostra estado neutro, nunca inventa dado ausente.
 */
export const CIRCUIT_HISTORY: Record<string, string> = {
  'CIR-0001':
    'Sede do GP da Austrália desde 1996 (antes, Adelaide). Traçado semipermanente no entorno do lago, mistura retas rápidas com curvas de média velocidade; abre tradicionalmente a temporada.',
  'CIR-0002':
    'Autódromo Internacional de Xangai, inaugurado em 2004 e desenhado por Hermann Tilke. Sua curva 1 em espiral, que fecha sobre si mesma por 270 graus, é uma das assinaturas visuais do calendário.',
  'CIR-0003':
    'Suzuka é o único circuito do mundo em forma de oito (as pistas se cruzam por passagem elevada). Palco histórico de decisões de título desde 1987, é um dos traçados mais respeitados pelos pilotos.',
  'CIR-0004':
    'Sede do GP do Barém desde 2004, primeiro GP de F1 no Oriente Médio. Circuito permanente no deserto, com grandes zonas de frenagem e iluminação completa para corridas noturnas.',
  'CIR-0005':
    'Jeddah Corniche construído à beira do Mar Vermelho, estreou em 2021. É um dos traçados mais rápidos e longos do calendário, com muros colados e mais de 20 curvas.',
  'CIR-0006':
    'Miami International Autodrome, no entorno do Hard Rock Stadium, estreou em 2022. Traçado temporário com retas longas e zonas de DRS generosas, no coração do entretenimento norte-americano.',
  'CIR-0007':
    'Gilles Villeneuve, em Montreal, é semipermanente na Île Notre-Dame. Famoso pelo Muro dos Campeões e por alternar aceleração máxima com chicanes traiçoeiras desde 1978.',
  'CIR-0008':
    'Monte Carlo é o circuito mais antigo e tradicional da F1: corrida desde 1929. Ruas estreitas de Montecarlo, sem área de escape, exigem precisão absoluta; vencer aqui é distintivo único entre os campeões.',
  'CIR-0009':
    'Barcelona-Catalunya recebe o GP da Espanha desde 1991. Traçado de referência para testes por décadas, com combinação de curvas técnicas (como a 3 longa) e reta principal longa.',
  'CIR-0010':
    'Madring estreia no calendário como circuito urbano da capital espanhola, agregando o ambiente de cidade ao calendário europeu da F1.',
  'CIR-0011':
    'Red Bull Ring, em Spielberg, herda a tradição do Österreichring. Traçado curto (10 curvas) com subidas e descidas acentuadas nos Alpes austríacos; o cenário montanhoso é uma marca visual do calendário.',
  'CIR-0012':
    'Silverstone sediou o primeiro GP de F1 da história, em 1950. Antigo aeródromo da RAF, com curvas de alta velocidade icônicas como Copse, Maggotts-Becketts e Abbey.',
  'CIR-0013':
    'Spa-Francorchamps, nas Ardenas belgas, é o traçado mais longo do calendário. Eau Rouge/Raidillon é a sequência de curvas mais famosa do automobilismo; clima instável é parte da sua lenda desde 1924.',
  'CIR-0014':
    'Hungaroring, perto de Budapeste, recebe o GP da Hungria desde 1986 — primeiro GP atrás da Cortina de Ferro. Curto e sinuoso, é apelidado de "Mônaco sem muros" pela dificuldade de ultrapassagem.',
  'CIR-0015':
    'Zandvoort é um circuito à beira do Mar do Norte, na Holanda, com dunas e inclinações em várias curvas (as banking de 18 graus na 3 e na 14). Casa de Max Verstappen desde o retorno da F1 em 2021.',
  'CIR-0016':
    'Monza, o Templo da Velocidade, corre desde 1922. Os três grandes chicanes e a curva Parabolica marcam o GP da Itália; a reta mais rápida do calendário e a torcida da Ferrari são lendárias.',
  'CIR-0017':
    'Baku City Circuit, no Azerbaijão, estreou em 2016. Mistura o castelo medieval (seção estreitíssima) com a reta mais longa da F1 (2,2 km) ao longo do litoral do Cáspio.',
  'CIR-0018':
    'Marina Bay, em Singapura, foi o primeiro GP noturno da F1 (2008). Circuito urbano sob holofotes, com 23 curvas e calor e umidade que desafiam pilotos e máquinas.',
  'CIR-0019':
    'Circuit of the Americas, em Austin, estreou em 2012. A subida em direção à curva 1 é assinatura do traçado, inspirado em referências como Silverstone e Hockenheim.',
  'CIR-0020':
    'Autódromo Hermanos Rodríguez, na Cidade do México, corre a mais de 2.200 m de altitude. O ar rarefeito desafia motores e freios; o estádio Foro Sol é um dos ambientes mais vibrantes do calendário.',
  'CIR-0021':
    'Interlagos, em São Paulo, é um dos traçados mais amados do mundo, desde 1940 (no atual layout desde 1990). Retas curtas, curvas em descida/subida e o Senna S tornam cada GP do Brasil imprevisível.',
  'CIR-0022':
    'Las Vegas Strip Circuit estreou em 2023, passando pelo Las Vegas Boulevard e pelo Bellagio. Reta ultrarrápida (até 340 km/h) pelo coração noturno de Las Vegas.',
  'CIR-0023':
    'Lusail International Circuit, no Catar, estreou na F1 em 2021. Circuito permanente de alta velocidade no deserto, com curvas de média rápida contínuas e corrida noturna com iluminação total.',
  'CIR-0024':
    'Yas Marina Circuit, em Abu Dhabi, desde 2009. Traçado noturno com o hotel sobre a reta e a marina ao lado; palco de finais de temporada e decisões de título.',
  'CIR-0025':
    'Autodromo Enzo e Dino Ferrari, em Imola, recebeu o GP de San Marino de 1981 a 2006 e voltou ao calendário em 2020 como GP da Emília-Romanha. Anti-horário, com zebras altas e curvas clássicas como Tamburello e Acque Minerali.',
  'CIR-0026':
    'Autódromo Internacional do Algarve, em Portimão, estreou na F1 em 2020. Relevo ondulado com quedas e subidas acentuadas e a curva final em declive que virou marca visual do traçado.',
  'CIR-0027':
    'Istanbul Park recebeu o GP da Turquia de 2005 a 2011 e depois entre 2020 e 2021. A Curva 8, longa e de múltiplos ápices em descida, é comparada a Eau Rouge.',
  'CIR-0028':
    'Sepang inaugurou, em 1999, a era dos circuitos desenhados por Hermann Tilke e sediou o GP da Malásia até 2017. Duas retas longas e o calor tropical úmido são suas marcas.',
  'CIR-0029':
    'Nürburgring, o "Inferno Verde", recebe GPs de F1 desde 1951. O GP-Strecke moderno (1984) convive com a lendária Nordschleife; clima frio e instável nas montanhas Eifel.',
  'CIR-0030':
    'Hockenheimring recebeu GPs de F1 de 1970 a 2019. O trecho do estádio (Motodrom) concentra as arquibancadas; o layout antigo cruzava a floresta com retas quilométricas.',
  'CIR-0031':
    'Circuit Paul Ricard, em Le Castellet, recebeu o GP da França entre 1971–1990 e de 2018 a 2022. Famoso pelas áreas de escape pintadas em listras azul e vermelha e pela reta Mistral.',
  'CIR-0032':
    'Magny-Cours, na Borgonha, sediou o GP da França de 1991 a 2008. Traçado técnico, com a chicane Imola e a curva Adelaide em ponto de frenagem brusco.',
  'CIR-0033':
    'Adelaide Street Circuit recebeu o GP da Austrália de 1985 a 1995, encerrando a era clássica dos GPs de rua. A Senna Chicane e as decisões de título de 1986 e 1994 são históricas.',
  'CIR-0034':
    'Circuito do Estoril, em Portugal, recebeu GPs de 1984 a 1996. Famoso pela chicane do sol e pelo vento Atlântico; palco de títulos históricos como o de 1988.',
  'CIR-0035':
    'Kyalami, em Midrand, recebeu o GP da África do Sul em várias eras (1967–1993). Traçado de altitude no planalto, refeito em 1991 e palco de vitórias históricas.',
  'CIR-0036':
    'Jerez–Ángel Nieto recebeu GPs de Espanha (1986–1990) e da Europa (1994 e 1997). A curva Crivillé e as decisões históricas de 1986 e 1997 marcaram o traçado.',
  'CIR-0037':
    'Mugello, na Toscana, é propriedade da Ferrari e recebeu o GP da Toscana em 2020. Traçado de alta velocidade entre colinas, com a reta principal Arrabbiata.',
  'CIR-0038':
    'Indianapolis Motor Speedway recebeu o GP dos Estados Unidos de 2000 a 2007, com o traçado misto usando parte do famoso oval inclinado.',
  'CIR-0039':
    'Fuji Speedway recebeu GPs do Japão em 2007 e 2008. Reta principal de 1,5 km aos pés do Monte Fuji, com setor final sinuoso entre as árvores.',
  'CIR-0040':
    'Autódromo Internacional Nelson Piquet (Jacarepaguá), no Rio de Janeiro, recebeu o GP do Brasil de 1978 a 1989. Traçado plano e rápido, demolido nos anos 2010.',
  'CIR-0041':
    'Brasília recebeu o GP do Brasil de 1974 a 1978. Circuito urbano planejado, entre os marcos modernistas da capital.',
  'CIR-0042':
    'Autódromo Internacional Ayrton Senna, em Goiânia, é palco tradicional do automobilismo brasileiro desde 1974, com reta longa e curvas técnicas no Centro-Oeste.',
  'CIR-0043':
    'Sochi Autodrom, na Rússia, recebeu GPs de 2014 a 2021. Circuito no Parque Olímpico, com a série de curvas em volta dos prédios olímpicos e reta longa.',
}

/** História do circuito (string vazia quando não há registro — estado neutro). */
export function circuitHistory(circuitId: string): string {
  return CIRCUIT_HISTORY[circuitId] || ''
}
