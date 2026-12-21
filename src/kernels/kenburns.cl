// Ken Burns zoom — OpenCL kernel for ffmpeg's `program_opencl` filter.
//
// The whole reason this kernel exists: ffmpeg's stock GPU scale/crop filters
// CANNOT animate a zoom. A crop's output size is fixed at filter-init, so every
// "zoomed" frame comes out identical — the motion silently disappears. The CPU
// `zoompan` filter can animate it but is single-threaded and slow on large
// images.
//
// This kernel does a genuinely GPU-native animated zoom: for every output pixel
// it samples a SHRINKING window of the source into a FIXED-size output. As the
// zoom factor grows, the sampled window shrinks around the centre, so the image
// appears to push in — with hardware bilinear sampling doing the resampling for
// free.
//
// Placeholders (__ZOOM_EXPR__) are substituted by the renderer before compile,
// so the same kernel serves zoom-in, zoom-out and the breathing loop.

__kernel void kenburns(__write_only image2d_t dst,
                       unsigned int frame_idx,
                       __read_only  image2d_t src)
{
    const sampler_t sampler = CLK_NORMALIZED_COORDS_TRUE |
                              CLK_ADDRESS_CLAMP_TO_EDGE   |
                              CLK_FILTER_LINEAR;

    int2  dst_pos  = (int2)(get_global_id(0), get_global_id(1));
    int2  dst_size = get_image_dim(dst);

    float t    = (float)frame_idx;          // output frame index
    float zoom = __ZOOM_EXPR__;             // >= 1.0; substituted per preset

    // Normalised output coord, re-centred, divided by zoom → shrinking window.
    float2 norm      = (float2)((float)dst_pos.x / (float)dst_size.x,
                                (float)dst_pos.y / (float)dst_size.y);
    float2 src_coord = (norm - 0.5f) / zoom + 0.5f;

    float4 val = read_imagef(src, sampler, src_coord);
    write_imagef(dst, dst_pos, val);
}
