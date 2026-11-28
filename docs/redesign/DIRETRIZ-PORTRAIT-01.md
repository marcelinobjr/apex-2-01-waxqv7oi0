# DIRETRIZ APEX-PORTRAIT-01 — Enquadramento de retratos (pilotos e managers)

> **Status:** PERMANENTE · **Registrada em:** 28/11/2026 (APEX-REDESIGN-01.01, ajuste
> final da Landing Page) · **Autoridade:** decisão do proprietário do projeto (MBJ)

## 1. Regra

Todo retrato de **piloto ou manager** exibido no app deve ser enquadrado assim:

1. **Alinhamento vertical superior** (o topo do container é a âncora do recorte);
2. **Centralização horizontal**;
3. **Preservação da cabeça e do rosto** — o recorte nunca pode cortá-los;
4. **Preservação das proporções originais** — sem distorção (`stretch`, largura/altura
   forçadas, filtros de transformação geométrica).

## 2. Padrão CSS

Para containers com recorte proporcional (largura e altura fixas pelo layout):

```css
object-fit: cover;
object-position: center top;
```

Quando o recorte `cover` comprometer a integridade do retrato (cabeça/rosto cortados
mesmo com a âncora superior), usar:

```css
object-fit: contain;
object-position: center top; /* mantém alinhamento superior e centralizado */
```

**Não alterar os arquivos originais das imagens** (nenhum recorte, crop ou reexport):
o enquadramento é sempre via CSS sobre o asset oficial servido pelo resolvedor
(APEX-ASSET-CANON-01 — repositório oficial
`marcelinobjr/apex-gp-manager-2-0-skuogw348`).

## 3. Onde se aplica

Todas as futuras implantações que renderizem retratos de pilotos/managers, em qualquer
grupo de telas do redesign:

- cards de pilotos (listas, grids, landing);
- contratos e negociação de pilotos;
- mercado de pilotos (transfers);
- academia / categorias de base;
- classificações e resultados;
- fichas técnicas (DriverTechnicalCard e afins);
- modais de sessão (TL1, grid, pódio) e qualquer outro container de retrato.

## 4. Histórico de execução

- **Registrada** em 28/11/2026, no ajuste final da Landing Page (APEX-REDESIGN-01.01):
  primeiro ponto aplicado = card "Pilotos" da Landing (`lnd-module-media--portrait`,
  cover + center top em `src/design-system/landing.css`).
