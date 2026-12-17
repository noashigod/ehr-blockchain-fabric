const app = require('./app');
const config = require('./config');

app.listen(config.port, () => {
    console.log(`EHR Backend API escuchando en http://localhost:${config.port}`);
    console.log(`Canal Fabric: ${config.fabric.channelName} | Chaincode: ${config.fabric.chaincodeName}`);
    console.log(`IPFS API: ${config.ipfs.apiUrl}`);
});
