//cookie options for accesstoken and refreshtoken, same options are used to clear them
//in prod the frontend and api are on different sites so cookies need sameSite none + secure
//locally both are localhost so lax is enough
const isProd=process.env.NODE_ENV==="production";

module.exports={
    httpOnly:true,
    secure:true,
    sameSite:isProd?"none":"lax",
};
