const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const validator = require("validator");
const { User } = require("../models/user");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const { validationatsignup } = require("../utils/validation");

const authRouter = express.Router();

//same options for setting and clearing, or the browser may keep the cookie
const options={
    httpOnly:true,
    secure:true
}

//never send the hashed password or the refresh token hash back
const safeUser = (user) => {
    const { password, refreshtoken, ...rest } = user.toObject();
    return rest;
};

authRouter.post("/signup",async(req,res)=>{
    //validating function
    validationatsignup(req);
    const {firstName,lastName,emailId,password,age,gender}=req.body;
    //hashing is done here
    const hashedpassword=await bcrypt.hash(password,10)
    const user=new User({
        firstName,
        lastName,
        emailId,
        password:hashedpassword,
        age,
        gender
    });

    const accessToken=jwt.sign({_id:user._id},process.env.JWT_ACCESS_SECRET,{expiresIn:"1h"});
    const refreshToken=jwt.sign({_id:user._id},process.env.JWT_REFRESH_SECRET,{expiresIn:"7d"});
    //only the sha256 hash of the refresh token is stored, never the token itself
    user.refreshtoken=crypto.createHash("sha256").update(refreshToken).digest("hex");

    try{
        await user.save();
    }catch(err){
        //schema rules that failed (name pattern, age, gender ...)
        if(err.name==="ValidationError"){
            throw new HttpError(400,Object.values(err.errors)[0].message);
        }
        throw err;
    }
    res.cookie("accesstoken",accessToken,options).cookie("refreshtoken",refreshToken,options).status(201).send(safeUser(user));
})

authRouter.post("/login", async(req,res)=>{
    const{emailId,password}=req.body;
    if(typeof emailId!=="string"||typeof password!=="string"||!validator.isEmail(emailId)){
        throw new HttpError(401,"invalid credentials");
    }
    const user=await User.findOne({emailId:emailId.trim().toLowerCase()});
    if(!user){
        throw new HttpError(401,"invalid credentials");
    }
    const ispasswordright=await bcrypt.compare(password,user.password);
    if(!ispasswordright){
        throw new HttpError(401,"invalid credentials");
    }
    const accessToken=jwt.sign({_id:user._id},process.env.JWT_ACCESS_SECRET,{expiresIn:"1h"});
    const refreshToken=jwt.sign({_id:user._id},process.env.JWT_REFRESH_SECRET,{expiresIn:"7d"});
    //only the sha256 hash of the refresh token is stored, never the token itself
    user.refreshtoken=crypto.createHash("sha256").update(refreshToken).digest("hex");
    await user.save();
    res.cookie("accesstoken",accessToken,options).cookie("refreshtoken",refreshToken,options).send(safeUser(user));
})

//the frontend calls this when an api call fails with 401 (access token expired)
//rotation: every refresh gives a brand new refresh token and the old one stops working
authRouter.post("/refresh",async(req,res)=>{
    const oldToken=req.cookies.refreshtoken;
    if(!oldToken){
        throw new HttpError(401,"no refresh token");
    }
    let decoded;
    try{
        decoded=jwt.verify(oldToken,process.env.JWT_REFRESH_SECRET);
    }catch(err){
        //expired or tampered with
        throw new HttpError(401,"invalid refresh token");
    }
    const user=await User.findById(decoded._id);
    if(!user||!user.refreshtoken){
        throw new HttpError(401,"please login again");
    }
    const oldHash=crypto.createHash("sha256").update(oldToken).digest("hex");
    if(oldHash!==user.refreshtoken){
        //a valid token that is no longer the current one means it was already rotated,
        //so it may have been stolen. kill the whole session
        user.refreshtoken=undefined;
        await user.save();
        throw new HttpError(401,"refresh token reuse detected, please login again");
    }
    const accessToken=jwt.sign({_id:user._id},process.env.JWT_ACCESS_SECRET,{expiresIn:"1h"});
    //jti makes the token unique even if two are issued in the same second
    const refreshToken=jwt.sign({_id:user._id,jti:crypto.randomUUID()},process.env.JWT_REFRESH_SECRET,{expiresIn:"7d"});
    user.refreshtoken=crypto.createHash("sha256").update(refreshToken).digest("hex");
    await user.save();
    res.cookie("accesstoken",accessToken,options).cookie("refreshtoken",refreshToken,options).send(safeUser(user));
})

authRouter.post("/logout",userauth,async (req,res)=>{
    const user= await User.findById(req.user._id);
    user.refreshtoken=undefined;
    await user.save();


    res.clearCookie("accesstoken",options);
    res.clearCookie("refreshtoken",options);
    res.send("logout successfull")
})

module.exports = authRouter;
