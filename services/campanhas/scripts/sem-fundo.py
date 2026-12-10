# Remove o fundo de uma imagem: python3 sem-fundo.py entrada saida.png (não chamar de rembg.py: esconderia a biblioteca)
# Modelo u2net (livre). Não trocar por bria-rmbg: a licença dele é comercial.
import sys
from rembg import new_session, remove

with open(sys.argv[1], 'rb') as f:
    data = f.read()
with open(sys.argv[2], 'wb') as f:
    f.write(remove(data, session=new_session('u2net')))
