#!/usr/bin/env bash
# Glossário em produção, sem commit nem deploy: o app lê conteudo/glossario.json do bucket de dados (o servidor guarda
# por até 2 min). Sem esse arquivo no S3, vale a cópia embutida no jar (src/main/resources/glossario.json).
#   ./glossario.sh enviar [arquivo]   → valida e envia (padrão: src/main/resources/glossario.json)
#   ./glossario.sh baixar [arquivo]   → baixa o que está no ar (padrão: o mesmo arquivo do repo)
#   ./glossario.sh versoes            → lista as versões guardadas (o bucket é versionado: dá para voltar atrás)
#   ./glossario.sh voltar <versão>    → põe de novo no ar uma versão listada em "versoes"
# Bucket: variável GLOSSARIO_BUCKET ou a saída DataBucketName da stack.
set -euo pipefail
cd "$(dirname "$0")"

STACK=painel-investimentos
REGION=${AWS_REGION:-us-east-1}
KEY=conteudo/glossario.json
PADRAO=src/main/resources/glossario.json

bucket() {
  if [[ -n "${GLOSSARIO_BUCKET:-}" ]]; then echo "$GLOSSARIO_BUCKET"; return; fi
  aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='DataBucketName'].OutputValue" --output text
}

case "${1:-}" in
  enviar)
    arq=${2:-$PADRAO}
    node .github/scripts/check-glossario.mjs "$arq"
    b=$(bucket)
    aws s3 cp "$arq" "s3://$b/$KEY" --region "$REGION" --content-type "application/json; charset=utf-8" --only-show-errors
    echo "Enviado para s3://$b/$KEY. No ar em até 2 minutos (recarregue a página do glossário)."
    ;;
  baixar)
    arq=${2:-$PADRAO}
    aws s3 cp "s3://$(bucket)/$KEY" "$arq" --region "$REGION" --only-show-errors
    echo "Baixado em $arq"
    ;;
  versoes)
    aws s3api list-object-versions --bucket "$(bucket)" --prefix "$KEY" --region "$REGION" \
      --query "Versions[?Key=='$KEY'].[LastModified,VersionId,Size,IsLatest]" --output table
    ;;
  voltar)
    v=${2:?informe a versão (veja ./glossario.sh versoes)}
    b=$(bucket)
    aws s3api copy-object --bucket "$b" --key "$KEY" --copy-source "$b/$KEY?versionId=$v" --region "$REGION" \
      --content-type "application/json; charset=utf-8" --metadata-directive REPLACE >/dev/null
    echo "Versão $v de volta no ar (em até 2 minutos)."
    ;;
  *)
    sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
