/**
 * circuitCalendarData — dados VISUAIS da etapa 5 (Calendário) da Carreira
 * Personalizada. APEX201-REDESIGN-CALENDARIO.
 *
 * O que vive aqui:
 *  - o mapa EXPLÍCITO CIR-XXXX -> arquivo em circuitos_imagens/ do repo
 *    oficial (APEX-ASSET-CANON-01: única fonte de assets do projeto);
 *  - o histórico dos circuitos, extraído de historico_circuitos.csv do
 *    mesmo repo (dados complementares da ficha individual).
 *
 * O que NUNCA vive aqui: substituição dos campos originais do catálogo
 * (imagem/svgPath) — fotografia, traçado e histórico são independentes.
 *
 * O mapeamento é por IDENTIFICADOR (CIR-XXXX), nunca por posição no
 * calendário, país ou aproximação de nome. Arquivos sem acento (nomes
 * reais do repo), correspondência conferida item a item.
 */

/** URL base crua (para referência de documentação). */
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
  'CIR-0025': '25-Zandvoort.jpg',
  'CIR-0026': '26-Turquia.jpg',
  'CIR-0027': '27-Coreia.jpg',
  'CIR-0028': '28-India.jpg',
  'CIR-0029': '29-Malasia.jpg',
  'CIR-0030': '30-Vietnam.jpg',
  'CIR-0031': '31-Franca.jpg',
  'CIR-0032': '32-Magny_Cours.jpg',
  'CIR-0033': '33-Alemanha.jpg',
  'CIR-0034': '34-Estoril.jpg',
  'CIR-0035': '35-Jerez.jpg',
  'CIR-0036': '36-Mugello.jpg',
  'CIR-0037': '37-Nurburgring.jpg',
  'CIR-0038': '38-Hockenheim.jpg',
  'CIR-0039': '39-Kyalami.jpg',
  'CIR-0040': '40-Buenos_Aires.jpg',
  'CIR-0041': '41-Brasilia.jpg',
  'CIR-0042': '42-Detroit.jpg',
  'CIR-0043': '43-Sochi.jpg',
}

/**
 * Histórico dos circuitos — trechos curtos e objetivos, extraídos do
 * historico_circuitos.csv do repo oficial. Chave = id do circuito.
 * Só entra aqui o que o CSV registra; circuito sem registro fica sem
 * texto (a ficha não inventa dados ausentes).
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
    'Zandvoort, na Holanda, é um circuito à beira do Mar do Norte com dunas e inclinações características; retorno ao calendário em 2021 após 36 anos.',
  'CIR-0026':
    'Istanbul Park, na Turquia, estreou em 2005. A curva 8 quadrupla de alta velocidade, em descida, é comparada a Eau Rouge e é uma das mais desafiadoras do mundo.',
  'CIR-0027':
    'Korean International Circuit, em Yeongam, recebeu o GP da Coreia entre 2010 e 2013. Metade permanente, metade urbano, com areta longa e zona de DRS generosa.',
  'CIR-0028':
    'Buddh International Circuit, na Índia, recebeu o GP da Índia entre 2011 e 2013. Traçado amplo e fluido, desenhado para favorecer a velocidade de reta.',
  'CIR-0029':
    'Sepang International Circuit, na Malásia, inaugurou a era Tilke em 1999. Duas retas longas e o calor tropical úmido são suas marcas registradas.',
  'CIR-0030':
    'Hanoi Street Circuit, no Vietnã, estreia como circuito urbano da capital, combinando seções de rua com um trecho permanente.',
  'CIR-0031':
    'Circuit Paul Ricard, na França, recebeu GPs entre 1971 e 1990 e depois de 2018. Famoso pelas cores Blue Line/Red Line nas escape e pela longa Mistral Straight.',
  'CIR-0032':
    'Magny-Cours, na Borgonha, sediou o GP da França de 1991 a 2008. Traçado técnico, com a chicane Imola e a curva Adelaide em ponto de frenagem brusco.',
  'CIR-0033':
    'Nürburgring é um dos circuitos mais históricos do mundo ("O Inferno Verde"). A Nordschleife de 20,8 km convive com o GP-Strecke moderno, palco de GPs de F1 desde 1951.',
  'CIR-0034':
    'Circuito do Estoril, em Portugal, recebeu GPs de 1984 a 1996. Famoso pela chicane do sol e pelo vento Atlântico; palco de títulos históricos como o de 1988.',
  'CIR-0035':
    'Jerez–Ángel Nieto, na Espanha, recebeu GPs de 1986 a 1997. Palco de decisões históricas (1986, 1990, 1997) e hoje sede tradicional do automobilismo ibérico.',
  'CIR-0036':
    'Mugello, na Toscana, é um traçado de alta velocidade entre colinas, propriedade da Ferrari; recebeu o GP da Toscana em 2020.',
  'CIR-0037':
    'Nürburgring (GP-Strecke) é a versão moderna do Inferno Verde, com curvas rápidas e o cenário das colinas de Eifel.',
  'CIR-0038':
    'Hockenheimring, na Alemanha, é palco de GPs desde 1970. Famoso pelo estádio (Südkurve) e pela longa reta pela floresta no layout antigo.',
  'CIR-0039':
    'Kyalami, na África do Sul, recebeu GPs entre 1967 e 1993 (e em 1985). Circuito de altitude em Midrand, com o histórico Leeukop ao fundo.',
  'CIR-0040':
    'Autódromo Oscar y Juan Gálvez, em Buenos Aires, recebeu GPs de 1953 a 1998. O curvão da Atalaya e o ambiente apaixonado da torcida argentina são históricos.',
  'CIR-0041':
    'Brasília recebeu o GP do Brasil de 1974 a 1978. Circuito urbano planejado, entre os marcos modernistas da capital.',
  'CIR-0042':
    'Detroit Street Circuit, recebeu GPs de F1 entre 1982 e 1988, pelas ruas do centro de Detroit, com muros colados e pista irregular.',
  'CIR-0043':
    'Sochi Autodrom, na Rússia, recebeu GPs de 2014 a 2021. Circuito no Parque Olímpico, com a série de curvas em volta dos prédios olímpicos e reta longa.',
}
